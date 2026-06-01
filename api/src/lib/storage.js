const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { TableClient } = require('@azure/data-tables');

const TABLE_NAME = process.env.TABLE_NAME || 'MundialPorra';
const CONNECTION_STRING = process.env.STORAGE_CONNECTION_STRING || process.env.AzureWebJobsStorage || '';
const LOCAL_STORE_PATH = process.env.LOCAL_STORE_PATH
  ? path.resolve(process.cwd(), process.env.LOCAL_STORE_PATH)
  : path.join(process.cwd(), '.local-store.json');

let tableClientPromise;
let localStoreWarningShown = false;

function hashToken(token) {
  const secret = process.env.TOKEN_SECRET || 'local-dev-secret-change-me';
  return crypto.createHmac('sha256', secret).update(String(token)).digest('hex');
}

function makeToken() {
  return crypto.randomBytes(24).toString('hex');
}

function makePlayerId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return crypto.randomBytes(16).toString('hex');
}

async function getTableClient() {
  if (!CONNECTION_STRING) return null;
  if (!tableClientPromise) {
    tableClientPromise = (async () => {
      const client = TableClient.fromConnectionString(CONNECTION_STRING, TABLE_NAME);
      try {
        await client.createTable();
      } catch (error) {
        if (error.statusCode !== 409) throw error;
      }
      return client;
    })();
  }
  return tableClientPromise;
}

async function readLocalStore() {
  if (!localStoreWarningShown) {
    console.warn('No STORAGE_CONNECTION_STRING configured. Using local JSON storage. Do not use this mode in production.');
    localStoreWarningShown = true;
  }
  try {
    return JSON.parse(await fs.readFile(LOCAL_STORE_PATH, 'utf8'));
  } catch {
    return { players: {}, state: null };
  }
}

async function writeLocalStore(store) {
  await fs.mkdir(path.dirname(LOCAL_STORE_PATH), { recursive: true });
  await fs.writeFile(LOCAL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function defaultState() {
  return {
    closed: false,
    results: {},
    groupRanks: {},
    qualified16: {},
    honors: {},
    updatedAt: new Date().toISOString()
  };
}

async function getState() {
  const client = await getTableClient();
  if (!client) {
    const store = await readLocalStore();
    return store.state || defaultState();
  }
  try {
    const entity = await client.getEntity('STATE', 'GLOBAL');
    return entity.json ? JSON.parse(entity.json) : defaultState();
  } catch (error) {
    if (error.statusCode === 404) return defaultState();
    throw error;
  }
}

async function saveState(state) {
  const next = { ...defaultState(), ...state, updatedAt: new Date().toISOString() };
  const client = await getTableClient();
  if (!client) {
    const store = await readLocalStore();
    store.state = next;
    await writeLocalStore(store);
    return next;
  }
  await client.upsertEntity({ partitionKey: 'STATE', rowKey: 'GLOBAL', json: JSON.stringify(next) }, 'Replace');
  return next;
}

async function createPlayer(name) {
  const id = makePlayerId();
  const token = makeToken();
  const now = new Date().toISOString();
  const player = {
    id,
    name: String(name || '').trim().slice(0, 80),
    tokenHash: hashToken(token),
    predictions: {},
    createdAt: now,
    updatedAt: now
  };

  const client = await getTableClient();
  if (!client) {
    const store = await readLocalStore();
    store.players[id] = player;
    await writeLocalStore(store);
    return { id, token, name: player.name };
  }

  await client.createEntity({
    partitionKey: 'PLAYER',
    rowKey: id,
    name: player.name,
    tokenHash: player.tokenHash,
    predictionsJson: JSON.stringify(player.predictions),
    createdAt: now,
    updatedAt: now
  });
  return { id, token, name: player.name };
}

function entityToPlayer(entity) {
  return {
    id: entity.rowKey,
    name: entity.name,
    tokenHash: entity.tokenHash,
    predictions: entity.predictionsJson ? JSON.parse(entity.predictionsJson) : {},
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt
  };
}

async function getPlayer(id) {
  const client = await getTableClient();
  if (!client) {
    const store = await readLocalStore();
    return store.players[id] || null;
  }
  try {
    return entityToPlayer(await client.getEntity('PLAYER', id));
  } catch (error) {
    if (error.statusCode === 404) return null;
    throw error;
  }
}

async function listPlayers() {
  const client = await getTableClient();
  if (!client) {
    const store = await readLocalStore();
    return Object.values(store.players || {});
  }
  const players = [];
  for await (const entity of client.listEntities()) {
    if (entity.partitionKey === 'PLAYER') players.push(entityToPlayer(entity));
  }
  return players;
}

async function savePredictions(id, predictions) {
  const player = await getPlayer(id);
  if (!player) return null;
  const now = new Date().toISOString();
  const client = await getTableClient();
  if (!client) {
    const store = await readLocalStore();
    store.players[id] = { ...player, predictions, updatedAt: now };
    await writeLocalStore(store);
    return store.players[id];
  }
  await client.updateEntity({
    partitionKey: 'PLAYER',
    rowKey: id,
    name: player.name,
    tokenHash: player.tokenHash,
    predictionsJson: JSON.stringify(predictions || {}),
    createdAt: player.createdAt,
    updatedAt: now
  }, 'Replace');
  return { ...player, predictions, updatedAt: now };
}

function verifyPlayerToken(player, token) {
  return Boolean(player && token && player.tokenHash === hashToken(token));
}

module.exports = {
  createPlayer,
  getPlayer,
  listPlayers,
  savePredictions,
  verifyPlayerToken,
  getState,
  saveState,
  defaultState
};
