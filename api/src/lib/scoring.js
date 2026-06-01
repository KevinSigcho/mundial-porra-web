function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function toNumber(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function outcome(homeGoals, awayGoals) {
  const h = toNumber(homeGoals);
  const a = toNumber(awayGoals);
  if (h === null || a === null) return null;
  if (h === a) return 'draw';
  return h > a ? 'home' : 'away';
}

function sameText(a, b) {
  return normalizeText(a) !== '' && normalizeText(a) === normalizeText(b);
}

function scorePlayer(predictions = {}, actual = {}, tournament) {
  const rules = tournament.scoringRules || {};
  const details = [];
  let total = 0;

  const add = (points, label, extra = {}) => {
    if (!points) return;
    total += points;
    details.push({ points, label, ...extra });
  };

  const predictedMatches = predictions.matches || {};
  const actualResults = actual.results || {};

  for (const match of tournament.matches) {
    const p = predictedMatches[String(match.id)] || predictedMatches[match.id] || {};
    const a = actualResults[String(match.id)] || actualResults[match.id] || {};
    const ph = toNumber(p.homeGoals);
    const pa = toNumber(p.awayGoals);
    const ah = toNumber(a.homeGoals);
    const aa = toNumber(a.awayGoals);
    if (ph === null || pa === null || ah === null || aa === null) continue;

    if (ph === ah && pa === aa) {
      add(rules.exactScore ?? 3, `Marcador exacto: ${match.home} - ${match.away}`, { type: 'exactScore', matchId: match.id });
    } else if (outcome(ph, pa) === outcome(ah, aa)) {
      add(rules.correctOutcome ?? 1, `Signo correcto: ${match.home} - ${match.away}`, { type: 'correctOutcome', matchId: match.id });
    }

    if (match.phase === 'knockout' && p.winner && a.winner && p.winner === a.winner) {
      add(rules.knockoutWinner ?? 2, `Ganador correcto del partido ${match.id}`, { type: 'knockoutWinner', matchId: match.id });
    }
  }

  const predictedRanks = predictions.groupRanks || {};
  const actualRanks = actual.groupRanks || {};
  for (const [group, teams] of Object.entries(actualRanks)) {
    if (!Array.isArray(teams)) continue;
    const predTeams = predictedRanks[group] || [];
    for (let i = 0; i < teams.length; i += 1) {
      if (sameText(predTeams[i], teams[i])) {
        add(rules.groupExactPosition ?? 2, `${i + 1}º exacto del grupo ${group}: ${teams[i]}`, { type: 'groupExactPosition', group, position: i + 1 });
      }
    }
  }

  const predictedQualified = predictions.qualified16 || {};
  const actualQualified = actual.qualified16 || {};
  for (const slot of tournament.qualificationSlots || []) {
    const code = slot.code;
    if (sameText(predictedQualified[code], actualQualified[code])) {
      add(rules.qualifiedExactTeam ?? 2, `Clasificado correcto ${code}: ${actualQualified[code]}`, { type: 'qualified16', slot: code });
    }
  }

  const predictedHonors = predictions.honors || {};
  const actualHonors = actual.honors || {};
  for (const honor of tournament.honors || []) {
    if (!sameText(predictedHonors[honor.key], actualHonors[honor.key])) continue;
    const points = honor.key === 'champion'
      ? (rules.champion ?? 8)
      : honor.key === 'runnerUp'
        ? (rules.runnerUp ?? 5)
        : honor.key === 'thirdPlace'
          ? (rules.thirdPlace ?? 4)
          : (rules.award ?? 3);
    add(points, `${honor.label}: ${actualHonors[honor.key]}`, { type: 'honor', honor: honor.key });
  }

  return { total, details };
}

module.exports = { scorePlayer, outcome, normalizeText };
