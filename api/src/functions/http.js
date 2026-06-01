const { app } = require('@azure/functions');
const tournament = require('../../data/tournamentData.json');
const {
  createPlayer,
  getPlayer,
  listPlayers,
  savePredictions,
  verifyPlayerToken,
  getState,
  saveState
} = require('../lib/storage');
const { scorePlayer } = require('../lib/scoring');

function json(body, status = 200) {
  return {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    },
    jsonBody: body
  };
}

function error(status, message) {
  return json({ error: message }, status);
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function getParam(request, name) {
  return request.params?.[name] || request.query.get(name);
}

function requireAdminCode(value) {
  const expected = process.env.ADMIN_CODE;
  return Boolean(expected && value && String(value) === expected);
}

function publicPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    createdAt: player.createdAt,
    updatedAt: player.updatedAt,
    predictions: player.predictions || {}
  };
}

function cleanPredictions(input) {
  const p = input && typeof input === 'object' ? input : {};
  return {
    matches: p.matches && typeof p.matches === 'object' ? p.matches : {},
    groupRanks: p.groupRanks && typeof p.groupRanks === 'object' ? p.groupRanks : {},
    qualified16: p.qualified16 && typeof p.qualified16 === 'object' ? p.qualified16 : {},
    honors: p.honors && typeof p.honors === 'object' ? p.honors : {}
  };
}

function cleanState(input) {
  const s = input && typeof input === 'object' ? input : {};
  return {
    closed: Boolean(s.closed),
    results: s.results && typeof s.results === 'object' ? s.results : {},
    groupRanks: s.groupRanks && typeof s.groupRanks === 'object' ? s.groupRanks : {},
    qualified16: s.qualified16 && typeof s.qualified16 === 'object' ? s.qualified16 : {},
    honors: s.honors && typeof s.honors === 'object' ? s.honors : {}
  };
}

app.http('config', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'config',
  handler: async () => {
    const state = await getState();
    return json({
      tournament,
      closed: Boolean(state.closed),
      joinCodeRequired: Boolean(process.env.PUBLIC_JOIN_CODE),
      updatedAt: state.updatedAt || null
    });
  }
});

app.http('create-player', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'player',
  handler: async (request) => {
    const body = await readBody(request);
    const name = String(body.name || '').trim();
    if (name.length < 2) return error(400, 'El nombre debe tener al menos 2 caracteres.');

    const joinCode = process.env.PUBLIC_JOIN_CODE;
    if (joinCode && body.joinCode !== joinCode) {
      return error(403, 'Código de invitación incorrecto.');
    }

    const state = await getState();
    if (state.closed) return error(403, 'La porra está cerrada.');

    const player = await createPlayer(name);
    return json({ player });
  }
});

app.http('get-player', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'player/{id}',
  handler: async (request) => {
    const id = getParam(request, 'id');
    const token = request.query.get('token');
    const player = await getPlayer(id);
    if (!verifyPlayerToken(player, token)) return error(401, 'No autorizado.');
    return json({ player: publicPlayer(player) });
  }
});

app.http('save-predictions', {
  methods: ['PUT', 'POST'],
  authLevel: 'anonymous',
  route: 'player/{id}/predictions',
  handler: async (request) => {
    const id = getParam(request, 'id');
    const body = await readBody(request);
    const player = await getPlayer(id);
    if (!verifyPlayerToken(player, body.token)) return error(401, 'No autorizado.');

    const state = await getState();
    if (state.closed) return error(403, 'La porra está cerrada. El administrador debe reabrirla para cambios.');

    const updated = await savePredictions(id, cleanPredictions(body.predictions));
    return json({ player: publicPlayer(updated) });
  }
});

app.http('leaderboard', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'leaderboard',
  handler: async () => {
    const state = await getState();
    const players = await listPlayers();
    const standings = players
      .map((player) => {
        const score = scorePlayer(player.predictions || {}, state, tournament);
        return {
          id: player.id,
          name: player.name,
          points: score.total,
          updatedAt: player.updatedAt,
          details: score.details.slice(0, 30)
        };
      })
      .sort((a, b) => b.points - a.points || String(a.name).localeCompare(String(b.name), 'es'));
    return json({ closed: Boolean(state.closed), standings, updatedAt: state.updatedAt || null });
  }
});

app.http('admin-state', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'admin/state',
  handler: async (request) => {
    if (!requireAdminCode(request.query.get('code'))) return error(401, 'Código admin incorrecto.');
    return json({ state: await getState(), tournament });
  }
});

app.http('admin-save-state', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'admin/state',
  handler: async (request) => {
    const body = await readBody(request);
    if (!requireAdminCode(body.code)) return error(401, 'Código admin incorrecto.');
    const state = await saveState(cleanState(body.state));
    return json({ state });
  }
});

app.http('admin-export', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'admin/export',
  handler: async (request) => {
    if (!requireAdminCode(request.query.get('code'))) return error(401, 'Código admin incorrecto.');
    const state = await getState();
    const players = await listPlayers();
    const exportBody = {
      exportedAt: new Date().toISOString(),
      tournament: tournament.title,
      state,
      players: players.map((player) => ({
        id: player.id,
        name: player.name,
        createdAt: player.createdAt,
        updatedAt: player.updatedAt,
        predictions: player.predictions || {},
        score: scorePlayer(player.predictions || {}, state, tournament).total
      }))
    };
    return {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': 'attachment; filename="porra-mundial-export.json"'
      },
      body: JSON.stringify(exportBody, null, 2)
    };
  }
});
