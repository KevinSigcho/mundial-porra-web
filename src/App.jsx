import { useEffect, useMemo, useState } from 'react';
import localTournament from './data/tournamentData.json';

const TABS = [
  ['predictions', 'Mis pronósticos'],
  ['leaderboard', 'Clasificación'],
  ['admin', 'Admin']
];

function api(path, options = {}) {
  return fetch(path, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {})
    }
  }).then(async (res) => {
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) throw new Error(data.error || `Error HTTP ${res.status}`);
    return data;
  });
}

function useLocalStorageState(key, initialValue) {
  const [value, setValue] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key);
      return stored ? JSON.parse(stored) : initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      if (value === null || value === undefined) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore storage quota/private mode errors
    }
  }, [key, value]);

  return [value, setValue];
}

function emptyPredictions(tournament) {
  const groupRanks = {};
  for (const group of Object.keys(tournament.groups || {})) groupRanks[group] = ['', '', '', ''];
  return { matches: {}, groupRanks, qualified16: {}, honors: {} };
}

function mergePredictions(tournament, existing = {}) {
  const base = emptyPredictions(tournament);
  return {
    matches: { ...base.matches, ...(existing.matches || {}) },
    groupRanks: { ...base.groupRanks, ...(existing.groupRanks || {}) },
    qualified16: { ...base.qualified16, ...(existing.qualified16 || {}) },
    honors: { ...base.honors, ...(existing.honors || {}) }
  };
}

function emptyState(tournament) {
  const groupRanks = {};
  for (const group of Object.keys(tournament.groups || {})) groupRanks[group] = ['', '', '', ''];
  return { closed: false, results: {}, groupRanks, qualified16: {}, honors: {} };
}

function mergeState(tournament, existing = {}) {
  const base = emptyState(tournament);
  return {
    closed: Boolean(existing.closed),
    results: { ...base.results, ...(existing.results || {}) },
    groupRanks: { ...base.groupRanks, ...(existing.groupRanks || {}) },
    qualified16: { ...base.qualified16, ...(existing.qualified16 || {}) },
    honors: { ...base.honors, ...(existing.honors || {}) }
  };
}

function allTeams(tournament) {
  return Object.values(tournament.groups || {}).flat();
}

function formatDate(value) {
  if (!value) return '';
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(value));
  } catch {
    return value;
  }
}

function inputNumber(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

function resolveEntry(entry, predictions, tournament, depth = 0) {
  if (!entry || depth > 6) return entry || '';
  const text = String(entry);
  const rankMatch = text.match(/^([1234])([A-L])$/);
  if (rankMatch) {
    const pos = Number(rankMatch[1]) - 1;
    const group = rankMatch[2];
    return predictions.groupRanks?.[group]?.[pos] || text;
  }
  if (/^3[A-L]+$/.test(text)) return predictions.qualified16?.[text] || text;

  const winMatch = text.match(/^W(\d+)$/);
  if (winMatch) {
    const match = tournament.matches.find((m) => String(m.id) === winMatch[1]);
    const pred = predictions.matches?.[winMatch[1]] || {};
    if (!match || !pred.winner) return text;
    return resolveEntry(pred.winner === 'home' ? match.home : match.away, predictions, tournament, depth + 1);
  }

  const loseMatch = text.match(/^L(\d+)$/);
  if (loseMatch) {
    const match = tournament.matches.find((m) => String(m.id) === loseMatch[1]);
    const pred = predictions.matches?.[loseMatch[1]] || {};
    if (!match || !pred.winner) return text;
    return resolveEntry(pred.winner === 'home' ? match.away : match.home, predictions, tournament, depth + 1);
  }

  return text;
}

function scoreClass(value) {
  return value === '' || value === null || value === undefined ? 'empty-score' : '';
}

function SelectTeam({ value, teams, onChange, disabled, allowEmpty = true }) {
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      {allowEmpty && <option value="">-- Elige --</option>}
      {teams.map((team) => (
        <option key={team} value={team}>{team}</option>
      ))}
    </select>
  );
}

function ScoreEditor({ value = {}, onChange, disabled, knockout = false, homeLabel = 'Local', awayLabel = 'Visitante' }) {
  const update = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="score-editor">
      <input
        className={scoreClass(value.homeGoals)}
        type="number"
        min="0"
        max="30"
        value={inputNumber(value.homeGoals)}
        onChange={(e) => update({ homeGoals: e.target.value })}
        disabled={disabled}
        aria-label={`Goles ${homeLabel}`}
      />
      <span>-</span>
      <input
        className={scoreClass(value.awayGoals)}
        type="number"
        min="0"
        max="30"
        value={inputNumber(value.awayGoals)}
        onChange={(e) => update({ awayGoals: e.target.value })}
        disabled={disabled}
        aria-label={`Goles ${awayLabel}`}
      />
      {knockout && (
        <select value={value.winner || ''} onChange={(e) => update({ winner: e.target.value })} disabled={disabled}>
          <option value="">Ganador</option>
          <option value="home">{homeLabel}</option>
          <option value="away">{awayLabel}</option>
        </select>
      )}
    </div>
  );
}

function MatchRow({ match, value, onChange, disabled, tournament, predictions }) {
  const isKnockout = match.phase === 'knockout';
  const homeLabel = isKnockout ? resolveEntry(match.home, predictions, tournament) : match.home;
  const awayLabel = isKnockout ? resolveEntry(match.away, predictions, tournament) : match.away;
  return (
    <tr>
      <td className="muted small">#{match.id}</td>
      <td className="muted small nowrap">{formatDate(match.dateTime)}</td>
      <td className="team-cell"><span className="flag">{match.homeFlag}</span>{homeLabel}<span className="slot-code">{isKnockout ? match.home : ''}</span></td>
      <td>
        <ScoreEditor
          value={value}
          onChange={onChange}
          disabled={disabled}
          knockout={isKnockout}
          homeLabel={homeLabel}
          awayLabel={awayLabel}
        />
      </td>
      <td className="team-cell right"><span className="slot-code">{isKnockout ? match.away : ''}</span>{awayLabel}<span className="flag">{match.awayFlag}</span></td>
    </tr>
  );
}

function GroupPredictions({ tournament, predictions, setPredictions, disabled }) {
  const teams = allTeams(tournament);
  const updateMatch = (id, value) => setPredictions((prev) => ({ ...prev, matches: { ...prev.matches, [id]: value } }));
  const updateRank = (group, index, team) => {
    setPredictions((prev) => {
      const nextRanks = [...(prev.groupRanks[group] || ['', '', '', ''])];
      nextRanks[index] = team;
      return { ...prev, groupRanks: { ...prev.groupRanks, [group]: nextRanks } };
    });
  };

  return (
    <section className="card">
      <h2>Fase de grupos</h2>
      <p className="muted">Pon marcador de cada partido y ordena los 4 equipos de cada grupo como en la hoja Pool.</p>
      {Object.entries(tournament.groups).map(([group, groupTeams]) => {
        const groupMatches = tournament.matches.filter((m) => m.phase === 'groups' && m.group === group);
        return (
          <details key={group} open={group === 'A'} className="group-block">
            <summary>Grupo {group}</summary>
            <div className="group-grid">
              <div>
                <table className="matches-table">
                  <tbody>
                    {groupMatches.map((match) => (
                      <MatchRow
                        key={match.id}
                        match={match}
                        value={predictions.matches[String(match.id)] || {}}
                        onChange={(value) => updateMatch(String(match.id), value)}
                        disabled={disabled}
                        tournament={tournament}
                        predictions={predictions}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ranking-box">
                <h3>Posición grupo {group}</h3>
                {[0, 1, 2, 3].map((idx) => (
                  <label key={idx}>
                    {idx + 1}º
                    <SelectTeam
                      value={predictions.groupRanks[group]?.[idx] || ''}
                      teams={groupTeams}
                      onChange={(team) => updateRank(group, idx, team)}
                      disabled={disabled}
                    />
                  </label>
                ))}
                <button
                  type="button"
                  className="ghost small-button"
                  disabled={disabled}
                  onClick={() => setPredictions((prev) => ({ ...prev, groupRanks: { ...prev.groupRanks, [group]: [...groupTeams] } }))}
                >
                  Rellenar orden inicial
                </button>
              </div>
            </div>
          </details>
        );
      })}
      <p className="muted small">Equipos totales cargados: {teams.length}.</p>
    </section>
  );
}

function Qualified16({ tournament, predictions, setPredictions, disabled }) {
  const teams = allTeams(tournament);
  const update = (code, team) => setPredictions((prev) => ({
    ...prev,
    qualified16: { ...prev.qualified16, [code]: team }
  }));

  const autofill = () => {
    setPredictions((prev) => {
      const qualified16 = { ...(prev.qualified16 || {}) };
      for (const slot of tournament.qualificationSlots) {
        const rankMatch = slot.code.match(/^([12])([A-L])$/);
        if (rankMatch) {
          const pos = Number(rankMatch[1]) - 1;
          const team = prev.groupRanks?.[rankMatch[2]]?.[pos];
          if (team) qualified16[slot.code] = team;
        }
      }
      return { ...prev, qualified16 };
    });
  };

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <h2>Clasificados a dieciseisavos</h2>
          <p className="muted">Los slots 1A, 2A, etc. se pueden autocompletar desde tus posiciones de grupo. Los mejores terceros se eligen manualmente.</p>
        </div>
        <button type="button" className="ghost" onClick={autofill} disabled={disabled}>Autocompletar 1º/2º</button>
      </div>
      <div className="slot-grid">
        {tournament.qualificationSlots.map((slot) => (
          <label key={slot.code}>
            <span>{slot.code}</span>
            <SelectTeam
              value={predictions.qualified16?.[slot.code] || ''}
              teams={teams}
              onChange={(team) => update(slot.code, team)}
              disabled={disabled}
            />
          </label>
        ))}
      </div>
    </section>
  );
}

function KnockoutPredictions({ tournament, predictions, setPredictions, disabled }) {
  const updateMatch = (id, value) => setPredictions((prev) => ({ ...prev, matches: { ...prev.matches, [id]: value } }));
  const stages = ['1/16', '1/8', '1/4', '1/2', '3-4', 'F'];
  return (
    <section className="card">
      <h2>Eliminatorias</h2>
      <p className="muted">Marca resultado y ganador de cada eliminatoria. Los nombres se van resolviendo con tus posiciones y ganadores anteriores.</p>
      {stages.map((stage) => {
        const matches = tournament.matches.filter((m) => m.phase === 'knockout' && m.stage === stage);
        if (!matches.length) return null;
        return (
          <details key={stage} open={stage === '1/16'} className="group-block">
            <summary>{matches[0].stageName}</summary>
            <table className="matches-table">
              <tbody>
                {matches.map((match) => (
                  <MatchRow
                    key={match.id}
                    match={match}
                    value={predictions.matches[String(match.id)] || {}}
                    onChange={(value) => updateMatch(String(match.id), value)}
                    disabled={disabled}
                    tournament={tournament}
                    predictions={predictions}
                  />
                ))}
              </tbody>
            </table>
          </details>
        );
      })}
    </section>
  );
}

function Honors({ tournament, predictions, setPredictions, disabled }) {
  const teams = allTeams(tournament);
  const teamHonorKeys = new Set(['champion', 'runnerUp', 'thirdPlace']);
  const update = (key, value) => setPredictions((prev) => ({ ...prev, honors: { ...prev.honors, [key]: value } }));
  return (
    <section className="card">
      <h2>Cuadro de honor y premios</h2>
      <div className="honors-grid">
        {tournament.honors.map((honor) => (
          <label key={honor.key}>
            <span>{honor.label}</span>
            {teamHonorKeys.has(honor.key) ? (
              <SelectTeam
                value={predictions.honors?.[honor.key] || ''}
                teams={teams}
                onChange={(value) => update(honor.key, value)}
                disabled={disabled}
              />
            ) : (
              <input
                value={predictions.honors?.[honor.key] || ''}
                onChange={(e) => update(honor.key, e.target.value)}
                disabled={disabled}
                placeholder="Escribe un jugador"
              />
            )}
          </label>
        ))}
      </div>
    </section>
  );
}

function JoinPanel({ playerRef, setPlayerRef, refreshPlayer, joinCodeRequired, closed }) {
  const [name, setName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  if (playerRef) {
    return (
      <div className="join-panel success">
        <span>Jugador: <strong>{playerRef.name}</strong></span>
        <button type="button" className="ghost" onClick={() => setPlayerRef(null)}>Cambiar jugador</button>
      </div>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const { player } = await api('/api/player', { method: 'POST', body: JSON.stringify({ name, joinCode }) });
      setPlayerRef(player);
      await refreshPlayer(player);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="join-panel" onSubmit={submit}>
      <div>
        <strong>Entra en la porra</strong>
        <p className="muted">Crea tu jugador en este navegador. Guarda siempre desde el mismo dispositivo o conserva el token del localStorage.</p>
      </div>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre" disabled={busy || closed} />
      {joinCodeRequired && <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Código de invitación" disabled={busy || closed} />}
      <button type="submit" disabled={busy || closed}>{busy ? 'Creando...' : 'Crear jugador'}</button>
      {closed && <span className="error-text">La porra está cerrada.</span>}
      {message && <span className="error-text">{message}</span>}
    </form>
  );
}

function PredictionsPage({ tournament, playerRef, playerData, setPlayerData, closed }) {
  const [predictions, setPredictions] = useState(() => mergePredictions(tournament, playerData?.predictions));
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPredictions(mergePredictions(tournament, playerData?.predictions));
  }, [playerData, tournament]);

  if (!playerRef) {
    return <section className="card"><h2>Primero crea tu jugador</h2><p className="muted">Después podrás rellenar todos los pronósticos.</p></section>;
  }

  const save = async () => {
    setSaving(true);
    setMessage('');
    try {
      const { player } = await api(`/api/player/${playerRef.id}/predictions`, {
        method: 'PUT',
        body: JSON.stringify({ token: playerRef.token, predictions })
      });
      setPlayerData(player);
      setMessage('Pronósticos guardados.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-stack">
      {closed && <div className="notice">La porra está cerrada. No se pueden guardar cambios hasta que el administrador la reabra.</div>}
      <div className="save-bar">
        <span>{message || 'Rellena tus pronósticos y guarda antes de salir.'}</span>
        <button type="button" onClick={save} disabled={saving || closed}>{saving ? 'Guardando...' : 'Guardar pronósticos'}</button>
      </div>
      <GroupPredictions tournament={tournament} predictions={predictions} setPredictions={setPredictions} disabled={closed} />
      <Qualified16 tournament={tournament} predictions={predictions} setPredictions={setPredictions} disabled={closed} />
      <KnockoutPredictions tournament={tournament} predictions={predictions} setPredictions={setPredictions} disabled={closed} />
      <Honors tournament={tournament} predictions={predictions} setPredictions={setPredictions} disabled={closed} />
      <div className="save-bar bottom">
        <span>{message || 'Último paso: guardar.'}</span>
        <button type="button" onClick={save} disabled={saving || closed}>{saving ? 'Guardando...' : 'Guardar pronósticos'}</button>
      </div>
    </div>
  );
}

function Leaderboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    try {
      setData(await api('/api/leaderboard'));
    } catch (err) {
      setError(err.message);
      setData({ standings: [] });
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <section className="card">
      <div className="section-header">
        <div>
          <h2>Clasificación</h2>
          <p className="muted">Se actualiza con los resultados introducidos por el administrador.</p>
        </div>
        <button type="button" className="ghost" onClick={load}>Actualizar</button>
      </div>
      {error && <p className="error-text">{error}</p>}
      <table className="leaderboard">
        <thead>
          <tr><th>#</th><th>Jugador</th><th>Puntos</th><th>Último cambio</th></tr>
        </thead>
        <tbody>
          {(data?.standings || []).map((row, index) => (
            <tr key={row.id}>
              <td>{index + 1}</td>
              <td>{row.name}</td>
              <td><strong>{row.points}</strong></td>
              <td className="muted small">{row.updatedAt ? new Date(row.updatedAt).toLocaleString('es-ES') : ''}</td>
            </tr>
          ))}
          {data && !data.standings.length && <tr><td colSpan="4" className="muted">Todavía no hay jugadores.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function AdminPage({ tournament, setClosed }) {
  const [code, setCode] = useLocalStorageState('porra-admin-code', '');
  const [codeInput, setCodeInput] = useState(code || '');
  const [state, setState] = useState(() => mergeState(tournament));
  const [message, setMessage] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const teams = allTeams(tournament);

  const load = async (adminCode = codeInput) => {
    setBusy(true);
    setMessage('');
    try {
      const res = await api(`/api/admin/state?code=${encodeURIComponent(adminCode)}`);
      setCode(adminCode);
      setState(mergeState(tournament, res.state));
      setClosed(Boolean(res.state.closed));
      setLoaded(true);
      setMessage('Admin cargado.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      const res = await api('/api/admin/state', { method: 'POST', body: JSON.stringify({ code, state }) });
      setState(mergeState(tournament, res.state));
      setClosed(Boolean(res.state.closed));
      setMessage('Estado guardado.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  const updateResult = (id, value) => setState((prev) => ({ ...prev, results: { ...prev.results, [id]: value } }));
  const updateRank = (group, index, team) => setState((prev) => {
    const next = [...(prev.groupRanks[group] || ['', '', '', ''])];
    next[index] = team;
    return { ...prev, groupRanks: { ...prev.groupRanks, [group]: next } };
  });
  const updateQualified = (codeValue, team) => setState((prev) => ({ ...prev, qualified16: { ...prev.qualified16, [codeValue]: team } }));
  const updateHonor = (key, value) => setState((prev) => ({ ...prev, honors: { ...prev.honors, [key]: value } }));

  const exportHref = `/api/admin/export?code=${encodeURIComponent(code || '')}`;

  if (!loaded) {
    return (
      <section className="card admin-login">
        <h2>Administración</h2>
        <p className="muted">Introduce el código ADMIN_CODE configurado en Azure.</p>
        <input value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder="Código admin" type="password" />
        <button type="button" onClick={() => load(codeInput)} disabled={busy}>{busy ? 'Entrando...' : 'Entrar'}</button>
        {message && <p className="error-text">{message}</p>}
      </section>
    );
  }

  return (
    <div className="page-stack">
      <div className="save-bar">
        <label className="inline-check"><input type="checkbox" checked={state.closed} onChange={(e) => setState((prev) => ({ ...prev, closed: e.target.checked }))} /> Cerrar porra a cambios</label>
        <span>{message}</span>
        <a className="button secondary" href={exportHref}>Exportar JSON</a>
        <button type="button" onClick={save} disabled={busy}>{busy ? 'Guardando...' : 'Guardar admin'}</button>
      </div>

      <section className="card">
        <h2>Resultados oficiales</h2>
        <p className="muted">Introduce marcadores reales. En eliminatorias selecciona también el lado ganador.</p>
        {['groups', 'knockout'].map((phase) => (
          <details key={phase} open={phase === 'groups'} className="group-block">
            <summary>{phase === 'groups' ? 'Fase de grupos' : 'Eliminatorias'}</summary>
            <table className="matches-table">
              <tbody>
                {tournament.matches.filter((m) => m.phase === phase).map((match) => (
                  <MatchRow
                    key={match.id}
                    match={match}
                    value={state.results[String(match.id)] || {}}
                    onChange={(value) => updateResult(String(match.id), value)}
                    disabled={false}
                    tournament={tournament}
                    predictions={{ matches: state.results, groupRanks: state.groupRanks, qualified16: state.qualified16 }}
                  />
                ))}
              </tbody>
            </table>
          </details>
        ))}
      </section>

      <section className="card">
        <h2>Clasificaciones reales de grupo</h2>
        <div className="rank-grid">
          {Object.entries(tournament.groups).map(([group, groupTeams]) => (
            <div key={group} className="ranking-box">
              <h3>Grupo {group}</h3>
              {[0, 1, 2, 3].map((idx) => (
                <label key={idx}>{idx + 1}º
                  <SelectTeam value={state.groupRanks[group]?.[idx] || ''} teams={groupTeams} onChange={(team) => updateRank(group, idx, team)} />
                </label>
              ))}
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Clasificados reales a dieciseisavos</h2>
        <div className="slot-grid">
          {tournament.qualificationSlots.map((slot) => (
            <label key={slot.code}><span>{slot.code}</span>
              <SelectTeam value={state.qualified16?.[slot.code] || ''} teams={teams} onChange={(team) => updateQualified(slot.code, team)} />
            </label>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Cuadro de honor real</h2>
        <div className="honors-grid">
          {tournament.honors.map((honor) => (
            <label key={honor.key}><span>{honor.label}</span>
              {['champion', 'runnerUp', 'thirdPlace'].includes(honor.key) ? (
                <SelectTeam value={state.honors?.[honor.key] || ''} teams={teams} onChange={(value) => updateHonor(honor.key, value)} />
              ) : (
                <input value={state.honors?.[honor.key] || ''} onChange={(e) => updateHonor(honor.key, e.target.value)} placeholder="Jugador" />
              )}
            </label>
          ))}
        </div>
      </section>

      <div className="save-bar bottom">
        <span>{message || 'Recuerda guardar los cambios de admin.'}</span>
        <button type="button" onClick={save} disabled={busy}>{busy ? 'Guardando...' : 'Guardar admin'}</button>
      </div>
    </div>
  );
}

export default function App() {
  const [tournament, setTournament] = useState(localTournament);
  const [closed, setClosed] = useState(false);
  const [joinCodeRequired, setJoinCodeRequired] = useState(false);
  const [tab, setTab] = useState('predictions');
  const [playerRef, setPlayerRef] = useLocalStorageState('porra-player', null);
  const [playerData, setPlayerData] = useState(null);
  const [loadMessage, setLoadMessage] = useState('');

  const counts = useMemo(() => ({
    teams: allTeams(tournament).length,
    matches: tournament.matches.length,
    groupMatches: tournament.matches.filter((m) => m.phase === 'groups').length,
    knockoutMatches: tournament.matches.filter((m) => m.phase === 'knockout').length
  }), [tournament]);

  const refreshPlayer = async (ref = playerRef) => {
    if (!ref?.id || !ref?.token) return;
    try {
      const res = await api(`/api/player/${ref.id}?token=${encodeURIComponent(ref.token)}`);
      setPlayerData(res.player);
    } catch (error) {
      setLoadMessage(`No se pudo cargar tu jugador: ${error.message}`);
    }
  };

  useEffect(() => {
    api('/api/config')
      .then((res) => {
        setTournament(res.tournament || localTournament);
        setClosed(Boolean(res.closed));
        setJoinCodeRequired(Boolean(res.joinCodeRequired));
      })
      .catch(() => {
        setTournament(localTournament);
        setLoadMessage('Modo sin API: se ve la plantilla, pero guardar requiere desplegar Azure Functions.');
      });
  }, []);

  useEffect(() => { refreshPlayer(); }, [playerRef?.id]);

  return (
    <div className="app">
      <header className="hero">
        <div>
          <p className="eyebrow">Mundial 2026</p>
          <h1>{tournament.title}</h1>
          <p className="hero-text">Web pública para jugar una porra con amigos, basada en el Excel: partidos, grupos, eliminatorias, cuadro de honor y premios.</p>
        </div>
        <div className="stat-card">
          <strong>{counts.matches}</strong><span>partidos</span>
          <strong>{counts.teams}</strong><span>equipos</span>
          <strong>{counts.knockoutMatches}</strong><span>eliminatorias</span>
        </div>
      </header>

      {loadMessage && <div className="notice">{loadMessage}</div>}
      <JoinPanel playerRef={playerRef} setPlayerRef={setPlayerRef} refreshPlayer={refreshPlayer} joinCodeRequired={joinCodeRequired} closed={closed} />

      <nav className="tabs">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>

      <main>
        {tab === 'predictions' && <PredictionsPage tournament={tournament} playerRef={playerRef} playerData={playerData} setPlayerData={setPlayerData} closed={closed} />}
        {tab === 'leaderboard' && <Leaderboard />}
        {tab === 'admin' && <AdminPage tournament={tournament} setClosed={setClosed} />}
      </main>

      <footer>
        <span>Datos importados de {tournament.source}. Horario: {tournament.timezone}.</span>
      </footer>
    </div>
  );
}
