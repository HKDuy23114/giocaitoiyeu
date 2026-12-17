import {
  CANVAS_PAD_X,
  CANVAS_PAD_Y,
  CARD_H,
  CARD_W,
  COL_GAP,
  ROW_GAP,
  createDefaultTeams,
  shuffleTeamsList,
  TEAM_COUNT,
} from "./bracketEngine";

// Standard 8-team Single Elimination seeding pairs: 1v8, 4v5, 3v6, 2v7
export const PLAYOFF_8_SEED_PAIRS = [
  [0, 7],
  [3, 4],
  [2, 5],
  [1, 6],
];

export function computeSwissStandings(teams, swissRounds = []) {
  const statsMap = new Map();
  teams.forEach((t, idx) => {
    statsMap.set(t.id, {
      team: t,
      teamId: t.id,
      seed: Number(t.seed) || idx + 1,
      wins: 0,
      losses: 0,
      mapWins: 0,
      mapLosses: 0,
      mapDiff: 0,
      buchholz: 0,
      opponents: new Set(),
      history: [],
      status: "active", // "qualified" | "eliminated" | "active"
      record: "0-0",
    });
  });

  swissRounds.forEach((roundObj) => {
    const matches = roundObj?.matches || {};
    Object.values(matches).forEach((m) => {
      if (!m || !m.teamIds?.[0] || !m.teamIds?.[1]) return;
      const [idA, idB] = m.teamIds;
      const sA = statsMap.get(idA);
      const sB = statsMap.get(idB);
      if (!sA || !sB) return;

      sA.opponents.add(idB);
      sB.opponents.add(idA);

      if (m.winnerId && (m.winnerId === idA || m.winnerId === idB)) {
        const scA = Number(m.scores?.[0] ?? 0);
        const scB = Number(m.scores?.[1] ?? 0);
        sA.mapWins += scA;
        sA.mapLosses += scB;
        sB.mapWins += scB;
        sB.mapLosses += scA;

        if (m.winnerId === idA) {
          sA.wins += 1;
          sB.losses += 1;
        } else {
          sB.wins += 1;
          sA.losses += 1;
        }

        sA.history.push({
          round: roundObj.round,
          opponentId: idB,
          scoreFor: scA,
          scoreAgainst: scB,
          won: m.winnerId === idA,
        });
        sB.history.push({
          round: roundObj.round,
          opponentId: idA,
          scoreFor: scB,
          scoreAgainst: scA,
          won: m.winnerId === idB,
        });
      }
    });
  });

  // Compute mapDiff, Buchholz, and qualification status
  statsMap.forEach((s) => {
    s.mapDiff = s.mapWins - s.mapLosses;
    s.record = `${s.wins}-${s.losses}`;
    if (s.wins >= 3) s.status = "qualified";
    else if (s.losses >= 3) s.status = "eliminated";
    else s.status = "active";

    let bh = 0;
    s.opponents.forEach((oppId) => {
      const opp = statsMap.get(oppId);
      if (opp) bh += opp.wins;
    });
    s.buchholz = bh;
  });

  const statusOrder = { qualified: 0, active: 1, eliminated: 2 };
  return Array.from(statsMap.values()).sort((a, b) => {
    if (statusOrder[a.status] !== statusOrder[b.status]) {
      return statusOrder[a.status] - statusOrder[b.status];
    }
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (a.losses !== b.losses) return a.losses - b.losses;
    if (b.mapDiff !== a.mapDiff) return b.mapDiff - a.mapDiff;
    if (b.buchholz !== a.buchholz) return b.buchholz - a.buchholz;
    return a.seed - b.seed;
  });
}

function getPoolBestOf() {
  return 1;
}

export function buildSwissRoundMatches({
  teams,
  swissRounds,
  roundNumber,
  randomDraw = false,
  customOrderIds = null,
}) {
  const standings = computeSwissStandings(teams, swissRounds.slice(0, roundNumber - 1));

  // Apply custom drag-and-drop order if provided
  let orderedStandings = standings;
  if (Array.isArray(customOrderIds) && customOrderIds.length > 0) {
    const rankMap = new Map(customOrderIds.map((id, idx) => [id, idx]));
    const statusOrder = { qualified: 0, active: 1, eliminated: 2 };
    orderedStandings = [...standings].sort((a, b) => {
      if (statusOrder[a.status] !== statusOrder[b.status]) {
        return statusOrder[a.status] - statusOrder[b.status];
      }
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (a.losses !== b.losses) return a.losses - b.losses;
      const ra = rankMap.has(a.teamId) ? rankMap.get(a.teamId) : 999;
      const rb = rankMap.has(b.teamId) ? rankMap.get(b.teamId) : 999;
      return ra - rb;
    });
  }

  // Group active teams by exact W-L record
  const pools = new Map();
  orderedStandings
    .filter((s) => s.status === "active")
    .forEach((s) => {
      const key = `${s.wins}-${s.losses}`;
      if (!pools.has(key)) {
        pools.set(key, { wins: s.wins, losses: s.losses, entries: [] });
      }
      pools.get(key).entries.push(s);
    });

  // Order pools from highest wins to lowest wins
  const sortedPools = Array.from(pools.entries()).sort(([, a], [, b]) => {
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.losses - b.losses;
  });

  const matches = {};
  let idx = 0;

  sortedPools.forEach(([poolKey, pool]) => {
    let poolTeams = pool.entries.map((e) => e.team);
    if (randomDraw) {
      poolTeams = shuffleTeamsList(poolTeams);
    }
    // Pair strictly in standing order: (1 vs 2), (3 vs 4), (5 vs 6)...
    const pairs = [];
    for (let i = 0; i + 1 < poolTeams.length; i += 2) {
      pairs.push([poolTeams[i], poolTeams[i + 1]]);
    }
    const bestOf = getPoolBestOf();

    let poolTag = "normal";
    if (pool.wins === 2 && pool.losses === 2) poolTag = "decider";
    else if (pool.wins === 2) poolTag = "advancement";
    else if (pool.losses === 2) poolTag = "elimination";

    pairs.forEach(([tA, tB]) => {
      const id = `sw-r${roundNumber}-${idx}`;
      matches[id] = {
        id,
        code: `R${roundNumber}-M${idx + 1}`,
        round: roundNumber,
        pool: poolKey,
        poolTag,
        bestOf,
        status: "pending",
        teamIds: [tA.id, tB.id],
        scores: [0, 0],
        winnerId: null,
        loserId: null,
        schedule: "",
        note: "",
      };
      idx += 1;
    });
  });

  return {
    round: roundNumber,
    matches,
    standingOrder: orderedStandings.map((s) => s.teamId),
  };
}

export function buildPlayoffs8Matches(qualifiedStandings = [], includeThirdPlace = true) {
  const matches = {};
  const top8 = qualifiedStandings.slice(0, 8);

  // Quarter-finals (4 matches, BO3)
  for (let i = 0; i < 4; i += 1) {
    const [idxA, idxB] = PLAYOFF_8_SEED_PAIRS[i];
    const tA = top8[idxA]?.team || null;
    const tB = top8[idxB]?.team || null;
    matches[`po-qf-${i}`] = {
      id: `po-qf-${i}`,
      code: `QF${i + 1}`,
      section: "po",
      roundIndex: 0,
      matchIndex: i,
      bestOf: 3,
      status: "pending",
      teamIds: [tA?.id || null, tB?.id || null],
      scores: [0, 0],
      winnerId: null,
      loserId: null,
      nextWin: { matchId: `po-sf-${Math.floor(i / 2)}`, slot: i % 2 },
      nextLose: null,
      schedule: "",
      note: "",
    };
  }

  // Semi-finals (2 matches, BO3)
  for (let i = 0; i < 2; i += 1) {
    matches[`po-sf-${i}`] = {
      id: `po-sf-${i}`,
      code: `SF${i + 1}`,
      section: "po",
      roundIndex: 1,
      matchIndex: i,
      bestOf: 3,
      status: "pending",
      teamIds: [null, null],
      scores: [0, 0],
      winnerId: null,
      loserId: null,
      nextWin: { matchId: "po-final-0", slot: i },
      nextLose: includeThirdPlace ? { matchId: "po-third-0", slot: i } : null,
      schedule: "",
      note: "",
    };
  }

  // Final (1 match, BO3)
  matches["po-final-0"] = {
    id: "po-final-0",
    code: "FINAL",
    section: "po",
    roundIndex: 2,
    matchIndex: 0,
    bestOf: 3,
    status: "pending",
    teamIds: [null, null],
    scores: [0, 0],
    winnerId: null,
    loserId: null,
    nextWin: null,
    nextLose: null,
    schedule: "",
    note: "",
  };

  if (includeThirdPlace) {
    matches["po-third-0"] = {
      id: "po-third-0",
      code: "3RD",
      section: "third",
      roundIndex: 2,
      matchIndex: 1,
      bestOf: 3,
      status: "pending",
      teamIds: [null, null],
      scores: [0, 0],
      winnerId: null,
      loserId: null,
      nextWin: null,
      nextLose: null,
      schedule: "",
      note: "",
    };
  }

  return matches;
}

export function createInitialSwissBracketState(options = {}) {
  const teams = options.teams || createDefaultTeams(TEAM_COUNT);
  const includeThirdPlace =
    options.includeThirdPlace !== undefined ? options.includeThirdPlace : true;

  const round1 = buildSwissRoundMatches({
    teams,
    swissRounds: [],
    roundNumber: 1,
    randomDraw: options.seedingMode === "random",
  });

  return {
    id: options.id || "",
    title: options.title || "Gió Cái Tôi Yêu — Swiss 16 Teams → Playoffs BO3",
    format: "swiss", // "swiss" | "single"
    seedingMode: options.seedingMode || "standard",
    swissBoMode: "bo1",
    includeThirdPlace,
    bracketReset: true,
    teams,
    swissRounds: [round1],
    standingOverrides: {}, // { [roundNumber]: [teamId, ...] }
    showKnockout: false,
    playoffs: buildPlayoffs8Matches([], includeThirdPlace),
    matches: {}, // used for single/double modes
    updatedAt: Date.now(),
  };
}

export function computePlayoffs8Layout(playoffs = {}, includeThirdPlace = true) {
  const positions = {};
  const connectors = [];
  const roundLabels = [];
  const stepY0 = CARD_H + ROW_GAP;

  const rounds = [
    { prefix: "po-qf", count: 4 },
    { prefix: "po-sf", count: 2 },
    { prefix: "po-final", count: 1 },
  ];

  rounds.forEach((r, colIdx) => {
    const x = CANVAS_PAD_X + colIdx * (CARD_W + COL_GAP);
    roundLabels.push({
      id: `po-label-${colIdx}`,
      section: "po",
      roundIndex: colIdx,
      x,
      y: CANVAS_PAD_Y - 32,
    });

    for (let i = 0; i < r.count; i += 1) {
      const matchId = `${r.prefix}-${i}`;
      if (!playoffs[matchId]) continue;
      let y;
      if (colIdx === 0) {
        y = CANVAS_PAD_Y + i * stepY0;
      } else {
        const prevPrefix = rounds[colIdx - 1].prefix;
        const prevA = positions[`${prevPrefix}-${i * 2}`];
        const prevB = positions[`${prevPrefix}-${i * 2 + 1}`];
        y = prevA && prevB ? (prevA.y + prevB.y) / 2 : CANVAS_PAD_Y + i * stepY0;
      }
      positions[matchId] = { x, y, w: CARD_W, h: CARD_H };
    }
  });

  if (includeThirdPlace && playoffs["po-third-0"] && positions["po-final-0"]) {
    const finalPos = positions["po-final-0"];
    positions["po-third-0"] = {
      x: finalPos.x,
      y: finalPos.y + CARD_H + 54,
      w: CARD_W,
      h: CARD_H,
    };
  }

  Object.values(playoffs).forEach((m) => {
    if (m.nextWin && positions[m.id] && positions[m.nextWin.matchId]) {
      const from = positions[m.id];
      const to = positions[m.nextWin.matchId];
      connectors.push({
        id: `${m.id}->${m.nextWin.matchId}`,
        fromMatchId: m.id,
        toMatchId: m.nextWin.matchId,
        teamId: m.winnerId,
        x1: from.x + from.w,
        y1: from.y + from.h / 2,
        x2: to.x,
        y2: to.y + (m.nextWin.slot === 0 ? to.h * 0.32 : to.h * 0.72),
      });
    }
  });

  const allPos = Object.values(positions);
  const maxX = Math.max(...allPos.map((p) => p.x + p.w), 800) + CANVAS_PAD_X;
  const maxY = Math.max(...allPos.map((p) => p.y + p.h), 420) + CANVAS_PAD_Y;

  return {
    positions,
    connectors,
    roundLabels,
    width: maxX,
    height: maxY,
    dividerY: null,
  };
}
