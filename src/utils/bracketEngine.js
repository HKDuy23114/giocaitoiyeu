export const TEAM_COUNT = 16;

// Standard 16-team tournament seeding order (1v16, 8v9, 5v12, 4v13, 3v14, 6v11, 7v10, 2v15)
export const STANDARD_16_SEED_PAIRS = [
  [1, 16],
  [8, 9],
  [5, 12],
  [4, 13],
  [3, 14],
  [6, 11],
  [7, 10],
  [2, 15],
];

export const SEQUENTIAL_16_SEED_PAIRS = [
  [1, 2],
  [3, 4],
  [5, 6],
  [7, 8],
  [9, 10],
  [11, 12],
  [13, 14],
  [15, 16],
];

export function createDefaultTeams(count = TEAM_COUNT) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `team-${idx + 1}`,
    seed: idx + 1,
    name: `Team ${idx + 1}`,
    isBye: false,
  }));
}

export function shuffleTeamsList(teams) {
  const copy = teams.map((t) => ({ ...t }));
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.map((t, idx) => ({
    ...t,
    seed: idx + 1,
  }));
}

function getRound1Pairs(teams, seedingMode = "standard") {
  const bySeed = new Map();
  teams.forEach((t, idx) => {
    const seed = Number(t.seed) || idx + 1;
    bySeed.set(seed, { ...t, seed });
  });

  const pairOrder =
    seedingMode === "sequential" ? SEQUENTIAL_16_SEED_PAIRS : STANDARD_16_SEED_PAIRS;

  return pairOrder.map(([s1, s2], idx) => [
    bySeed.get(s1) || teams[idx * 2] || null,
    bySeed.get(s2) || teams[idx * 2 + 1] || null,
  ]);
}

function makeMatch({
  id,
  code,
  section,
  roundIndex,
  matchIndex,
  bestOf = 3,
  nextWin = null,
  nextLose = null,
}) {
  return {
    id,
    code,
    section, // "ub" | "lb" | "gf" | "third"
    roundIndex,
    matchIndex,
    bestOf,
    status: "pending", // "pending" | "live" | "completed"
    teamIds: [null, null],
    scores: [0, 0],
    winnerId: null,
    loserId: null,
    nextWin, // { matchId, slot: 0 | 1 }
    nextLose, // { matchId, slot: 0 | 1 }
    schedule: "",
    note: "",
    draftRoomId: "",
  };
}

export function buildSingleEliminationMatches({
  teams,
  seedingMode = "standard",
  defaultBestOf = 3,
  includeThirdPlace = true,
}) {
  const matches = {};
  const pairs = getRound1Pairs(teams, seedingMode);
  let codeCounter = 1;

  // Round 1 (8 matches)
  for (let i = 0; i < 8; i += 1) {
    const id = `ub-r1-${i}`;
    const m = makeMatch({
      id,
      code: `M${codeCounter++}`,
      section: "ub",
      roundIndex: 0,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: `ub-r2-${Math.floor(i / 2)}`, slot: i % 2 },
    });
    m.teamIds = [pairs[i][0]?.id || null, pairs[i][1]?.id || null];
    matches[id] = m;
  }

  // Round 2 - Quarterfinals (4 matches)
  for (let i = 0; i < 4; i += 1) {
    const id = `ub-r2-${i}`;
    matches[id] = makeMatch({
      id,
      code: `M${codeCounter++}`,
      section: "ub",
      roundIndex: 1,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: `ub-r3-${Math.floor(i / 2)}`, slot: i % 2 },
    });
  }

  // Round 3 - Semifinals (2 matches)
  for (let i = 0; i < 2; i += 1) {
    const id = `ub-r3-${i}`;
    matches[id] = makeMatch({
      id,
      code: `M${codeCounter++}`,
      section: "ub",
      roundIndex: 2,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: "ub-r4-0", slot: i },
      nextLose: includeThirdPlace ? { matchId: "third-0", slot: i } : null,
    });
  }

  // Round 4 - Final (1 match)
  matches["ub-r4-0"] = makeMatch({
    id: "ub-r4-0",
    code: `M${codeCounter++}`,
    section: "ub",
    roundIndex: 3,
    matchIndex: 0,
    bestOf: defaultBestOf === 1 ? 3 : 5,
  });

  if (includeThirdPlace) {
    matches["third-0"] = makeMatch({
      id: "third-0",
      code: `3RD`,
      section: "third",
      roundIndex: 3,
      matchIndex: 1,
      bestOf: defaultBestOf,
    });
  }

  return resolveByeMatches(matches, teams);
}

export function buildDoubleEliminationMatches({
  teams,
  seedingMode = "standard",
  defaultBestOf = 3,
  bracketReset = true,
}) {
  const matches = {};
  const pairs = getRound1Pairs(teams, seedingMode);
  let ubCounter = 1;
  let lbCounter = 1;

  // UB R1 (8 matches)
  for (let i = 0; i < 8; i += 1) {
    const id = `ub-r1-${i}`;
    const m = makeMatch({
      id,
      code: `U${ubCounter++}`,
      section: "ub",
      roundIndex: 0,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: `ub-r2-${Math.floor(i / 2)}`, slot: i % 2 },
      nextLose: { matchId: `lb-r1-${Math.floor(i / 2)}`, slot: i % 2 },
    });
    m.teamIds = [pairs[i][0]?.id || null, pairs[i][1]?.id || null];
    matches[id] = m;
  }

  // UB R2 (4 matches)
  for (let i = 0; i < 4; i += 1) {
    const id = `ub-r2-${i}`;
    matches[id] = makeMatch({
      id,
      code: `U${ubCounter++}`,
      section: "ub",
      roundIndex: 1,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: `ub-r3-${Math.floor(i / 2)}`, slot: i % 2 },
      nextLose: { matchId: `lb-r2-${3 - i}`, slot: 1 },
    });
  }

  // UB R3 (2 matches)
  for (let i = 0; i < 2; i += 1) {
    const id = `ub-r3-${i}`;
    matches[id] = makeMatch({
      id,
      code: `U${ubCounter++}`,
      section: "ub",
      roundIndex: 2,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: "ub-r4-0", slot: i },
      nextLose: { matchId: `lb-r4-${1 - i}`, slot: 1 },
    });
  }

  // UB R4 - UB Final (1 match)
  matches["ub-r4-0"] = makeMatch({
    id: "ub-r4-0",
    code: `U${ubCounter++}`,
    section: "ub",
    roundIndex: 3,
    matchIndex: 0,
    bestOf: defaultBestOf,
    nextWin: { matchId: "gf-0", slot: 0 },
    nextLose: { matchId: "lb-r6-0", slot: 1 },
  });

  // LB R1 (4 matches)
  for (let i = 0; i < 4; i += 1) {
    const id = `lb-r1-${i}`;
    matches[id] = makeMatch({
      id,
      code: `L${lbCounter++}`,
      section: "lb",
      roundIndex: 0,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: `lb-r2-${i}`, slot: 0 },
    });
  }

  // LB R2 (4 matches)
  for (let i = 0; i < 4; i += 1) {
    const id = `lb-r2-${i}`;
    matches[id] = makeMatch({
      id,
      code: `L${lbCounter++}`,
      section: "lb",
      roundIndex: 1,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: `lb-r3-${Math.floor(i / 2)}`, slot: i % 2 },
    });
  }

  // LB R3 (2 matches)
  for (let i = 0; i < 2; i += 1) {
    const id = `lb-r3-${i}`;
    matches[id] = makeMatch({
      id,
      code: `L${lbCounter++}`,
      section: "lb",
      roundIndex: 2,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: `lb-r4-${i}`, slot: 0 },
    });
  }

  // LB R4 (2 matches)
  for (let i = 0; i < 2; i += 1) {
    const id = `lb-r4-${i}`;
    matches[id] = makeMatch({
      id,
      code: `L${lbCounter++}`,
      section: "lb",
      roundIndex: 3,
      matchIndex: i,
      bestOf: defaultBestOf,
      nextWin: { matchId: "lb-r5-0", slot: i },
    });
  }

  // LB R5 - LB Semifinal (1 match)
  matches["lb-r5-0"] = makeMatch({
    id: "lb-r5-0",
    code: `L${lbCounter++}`,
    section: "lb",
    roundIndex: 4,
    matchIndex: 0,
    bestOf: defaultBestOf,
    nextWin: { matchId: "lb-r6-0", slot: 0 },
  });

  // LB R6 - LB Final (1 match)
  matches["lb-r6-0"] = makeMatch({
    id: "lb-r6-0",
    code: `L${lbCounter++}`,
    section: "lb",
    roundIndex: 5,
    matchIndex: 0,
    bestOf: defaultBestOf,
    nextWin: { matchId: "gf-0", slot: 1 },
  });

  // Grand Final
  matches["gf-0"] = makeMatch({
    id: "gf-0",
    code: "GF",
    section: "gf",
    roundIndex: 4,
    matchIndex: 0,
    bestOf: defaultBestOf === 1 ? 3 : 5,
  });

  if (bracketReset) {
    matches["gf-1"] = makeMatch({
      id: "gf-1",
      code: "GF2",
      section: "gf",
      roundIndex: 5,
      matchIndex: 0,
      bestOf: defaultBestOf === 1 ? 3 : 5,
    });
  }

  return resolveByeMatches(matches, teams);
}

export function resolveByeMatches(matches, teams) {
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const next = structuredClone(matches);

  // Check UB R1 for BYE teams and auto-advance
  for (let i = 0; i < 8; i += 1) {
    const m = next[`ub-r1-${i}`];
    if (!m) continue;
    const t0 = teamMap.get(m.teamIds[0]);
    const t1 = teamMap.get(m.teamIds[1]);
    const b0 = !t0 || t0.isBye || !t0.name.trim();
    const b1 = !t1 || t1.isBye || !t1.name.trim();

    if (b0 && !b1) {
      applyMatchOutcome(next, m.id, {
        scores: [0, 1],
        winnerId: t1.id,
        status: "completed",
      });
    } else if (!b0 && b1) {
      applyMatchOutcome(next, m.id, {
        scores: [1, 0],
        winnerId: t0.id,
        status: "completed",
      });
    }
  }
  return next;
}

function clearDownstreamSlot(matches, matchId, slot) {
  const target = matches[matchId];
  if (!target) return;

  const removedTeamId = target.teamIds[slot];
  target.teamIds[slot] = null;

  // If the target match already had a result involving the removed team, reset it and cascade
  if (
    target.winnerId ||
    target.loserId ||
    target.status === "completed" ||
    removedTeamId
  ) {
    const prevWinner = target.winnerId;
    const prevLoser = target.loserId;
    target.winnerId = null;
    target.loserId = null;
    target.scores = [0, 0];
    if (target.status === "completed") {
      target.status = "pending";
    }

    if (prevWinner && target.nextWin) {
      clearDownstreamSlot(matches, target.nextWin.matchId, target.nextWin.slot);
    }
    if (prevLoser && target.nextLose) {
      clearDownstreamSlot(matches, target.nextLose.matchId, target.nextLose.slot);
    }

    // Handle Grand Final reset cascade
    if (matchId === "gf-0" && matches["gf-1"]) {
      matches["gf-1"].teamIds = [null, null];
      matches["gf-1"].scores = [0, 0];
      matches["gf-1"].winnerId = null;
      matches["gf-1"].loserId = null;
      matches["gf-1"].status = "pending";
    }
  }
}

export function applyMatchOutcome(matches, matchId, update) {
  const next = typeof matches === "object" ? structuredClone(matches) : {};
  const m = next[matchId];
  if (!m) return next;

  const prevWinner = m.winnerId;
  const prevLoser = m.loserId;

  if (Array.isArray(update.scores)) {
    m.scores = [
      Math.max(0, Number(update.scores[0]) || 0),
      Math.max(0, Number(update.scores[1]) || 0),
    ];
  }
  if (update.bestOf !== undefined) {
    m.bestOf = Number(update.bestOf) || 3;
  }
  if (update.status !== undefined) {
    m.status = update.status;
  }
  if (update.schedule !== undefined) {
    m.schedule = update.schedule;
  }
  if (update.note !== undefined) {
    m.note = update.note;
  }
  if (update.draftRoomId !== undefined) {
    m.draftRoomId = update.draftRoomId;
  }

  let newWinner = update.winnerId !== undefined ? update.winnerId : m.winnerId;
  let newLoser = null;

  if (newWinner && (newWinner === m.teamIds[0] || newWinner === m.teamIds[1])) {
    newLoser = newWinner === m.teamIds[0] ? m.teamIds[1] : m.teamIds[0];
    m.winnerId = newWinner;
    m.loserId = newLoser || null;
    if (update.status === undefined) {
      m.status = "completed";
    }
  } else if (update.winnerId === null) {
    m.winnerId = null;
    m.loserId = null;
    if (update.status === undefined) {
      m.status = "pending";
    }
  }

  // Cascade if winner changed
  if (m.nextWin && prevWinner !== m.winnerId) {
    if (prevWinner) {
      clearDownstreamSlot(next, m.nextWin.matchId, m.nextWin.slot);
    }
    if (m.winnerId && next[m.nextWin.matchId]) {
      next[m.nextWin.matchId].teamIds[m.nextWin.slot] = m.winnerId;
    }
  }

  // Cascade if loser changed (Double Elim or 3rd Place)
  if (m.nextLose && prevLoser !== m.loserId) {
    if (prevLoser) {
      clearDownstreamSlot(next, m.nextLose.matchId, m.nextLose.slot);
    }
    if (m.loserId && next[m.nextLose.matchId]) {
      next[m.nextLose.matchId].teamIds[m.nextLose.slot] = m.loserId;
    }
  }

  // Handle Grand Final bracket reset (if LB winner beats UB winner in gf-0)
  if (matchId === "gf-0" && next["gf-1"]) {
    const gfReset = next["gf-1"];
    if (m.winnerId && m.winnerId === m.teamIds[1]) {
      // LB champion won Game 1 -> trigger bracket reset!
      gfReset.teamIds = [m.teamIds[0], m.teamIds[1]];
    } else {
      gfReset.teamIds = [null, null];
      gfReset.scores = [0, 0];
      gfReset.winnerId = null;
      gfReset.loserId = null;
      gfReset.status = "pending";
    }
  }

  return next;
}

export function getTournamentPlacements(bracket) {
  const { format, matches, teams } = bracket;
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const getTeam = (id) => (id ? teamMap.get(id) || null : null);

  if (format === "double") {
    const gf0 = matches["gf-0"];
    const gf1 = matches["gf-1"];
    const activeFinal =
      gf1 && gf1.teamIds[0] && gf1.teamIds[1] && gf1.winnerId ? gf1 : gf0;

    const champion = activeFinal?.winnerId ? getTeam(activeFinal.winnerId) : null;
    const runnerUp = activeFinal?.loserId ? getTeam(activeFinal.loserId) : null;
    const third = matches["lb-r6-0"]?.loserId
      ? getTeam(matches["lb-r6-0"].loserId)
      : null;

    return { champion, runnerUp, third };
  }

  const finalMatch = matches["ub-r4-0"];
  const thirdMatch = matches["third-0"];
  return {
    champion: finalMatch?.winnerId ? getTeam(finalMatch.winnerId) : null,
    runnerUp: finalMatch?.loserId ? getTeam(finalMatch.loserId) : null,
    third: thirdMatch?.winnerId ? getTeam(thirdMatch.winnerId) : null,
  };
}

// Deterministic layout geometry for SVG connectors, Pan/Zoom Canvas, Mini-Map, and PNG Export
export const CARD_W = 248;
export const CARD_H = 82;
export const COL_GAP = 64;
export const ROW_GAP = 22;
export const CANVAS_PAD_X = 40;
export const CANVAS_PAD_Y = 56;

export function computeBracketLayout(bracket) {
  const { format, matches, includeThirdPlace, bracketReset } = bracket;
  const positions = {};
  const connectors = [];
  const roundLabels = [];

  if (format === "single") {
    const rounds = [
      { key: "r1", count: 8, roundIndex: 0 },
      { key: "r2", count: 4, roundIndex: 1 },
      { key: "r3", count: 2, roundIndex: 2 },
      { key: "r4", count: 1, roundIndex: 3 },
    ];

    const stepY0 = CARD_H + ROW_GAP;
    rounds.forEach((r, colIdx) => {
      const x = CANVAS_PAD_X + colIdx * (CARD_W + COL_GAP);
      roundLabels.push({
        id: `se-label-${colIdx}`,
        section: "ub",
        roundIndex: colIdx,
        x,
        y: CANVAS_PAD_Y - 32,
      });

      for (let i = 0; i < r.count; i += 1) {
        const matchId = `ub-r${colIdx + 1}-${i}`;
        if (!matches[matchId]) continue;

        let y;
        if (colIdx === 0) {
          y = CANVAS_PAD_Y + i * stepY0;
        } else {
          const prevA = positions[`ub-r${colIdx}-${i * 2}`];
          const prevB = positions[`ub-r${colIdx}-${i * 2 + 1}`];
          y = prevA && prevB ? (prevA.y + prevB.y) / 2 : CANVAS_PAD_Y + i * stepY0;
        }
        positions[matchId] = { x, y, w: CARD_W, h: CARD_H };
      }
    });

    if (includeThirdPlace && matches["third-0"] && positions["ub-r4-0"]) {
      const finalPos = positions["ub-r4-0"];
      positions["third-0"] = {
        x: finalPos.x,
        y: finalPos.y + CARD_H + 54,
        w: CARD_W,
        h: CARD_H,
      };
    }

    Object.values(matches).forEach((m) => {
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
    const maxY = Math.max(...allPos.map((p) => p.y + p.h), 500) + CANVAS_PAD_Y;

    return {
      positions,
      connectors,
      roundLabels,
      width: maxX,
      height: maxY,
      dividerY: null,
    };
  }

  // Double Elimination layout
  const stepY0 = CARD_H + ROW_GAP;
  // Upper Bracket (4 rounds)
  [8, 4, 2, 1].forEach((count, colIdx) => {
    const x = CANVAS_PAD_X + colIdx * (CARD_W + COL_GAP);
    roundLabels.push({
      id: `ub-label-${colIdx}`,
      section: "ub",
      roundIndex: colIdx,
      x,
      y: CANVAS_PAD_Y - 32,
    });

    for (let i = 0; i < count; i += 1) {
      const matchId = `ub-r${colIdx + 1}-${i}`;
      if (!matches[matchId]) continue;
      let y;
      if (colIdx === 0) {
        y = CANVAS_PAD_Y + i * stepY0;
      } else {
        const prevA = positions[`ub-r${colIdx}-${i * 2}`];
        const prevB = positions[`ub-r${colIdx}-${i * 2 + 1}`];
        y = prevA && prevB ? (prevA.y + prevB.y) / 2 : CANVAS_PAD_Y + i * stepY0;
      }
      positions[matchId] = { x, y, w: CARD_W, h: CARD_H };
    }
  });

  // Grand Final placed to the right of UB Final (colIdx 4 and optional 5)
  const gfX = CANVAS_PAD_X + 4 * (CARD_W + COL_GAP);
  if (matches["gf-0"] && positions["ub-r4-0"]) {
    roundLabels.push({
      id: "gf-label-0",
      section: "gf",
      roundIndex: 0,
      x: gfX,
      y: CANVAS_PAD_Y - 32,
    });
    positions["gf-0"] = {
      x: gfX,
      y: positions["ub-r4-0"].y + 80,
      w: CARD_W,
      h: CARD_H,
    };
  }

  if (bracketReset && matches["gf-1"] && positions["gf-0"]) {
    const gf1X = CANVAS_PAD_X + 5 * (CARD_W + COL_GAP);
    roundLabels.push({
      id: "gf-label-1",
      section: "gf",
      roundIndex: 1,
      x: gf1X,
      y: CANVAS_PAD_Y - 32,
    });
    positions["gf-1"] = {
      x: gf1X,
      y: positions["gf-0"].y,
      w: CARD_W,
      h: CARD_H,
    };
  }

  const ubBottom = Math.max(
    ...Object.entries(positions)
      .filter(([id]) => id.startsWith("ub-"))
      .map(([, p]) => p.y + p.h)
  );
  const dividerY = ubBottom + 46;
  const lbStartY = dividerY + 64;

  // Lower Bracket (6 rounds)
  const lbCounts = [4, 4, 2, 2, 1, 1];
  lbCounts.forEach((count, colIdx) => {
    const x = CANVAS_PAD_X + colIdx * (CARD_W + COL_GAP);
    roundLabels.push({
      id: `lb-label-${colIdx}`,
      section: "lb",
      roundIndex: colIdx,
      x,
      y: lbStartY - 32,
    });

    for (let i = 0; i < count; i += 1) {
      const matchId = `lb-r${colIdx + 1}-${i}`;
      if (!matches[matchId]) continue;

      let y;
      if (colIdx === 0) {
        y = lbStartY + i * stepY0;
      } else if (colIdx === 1) {
        y = positions[`lb-r1-${i}`].y;
      } else if (colIdx === 2) {
        const a = positions[`lb-r2-${i * 2}`];
        const b = positions[`lb-r2-${i * 2 + 1}`];
        y = (a.y + b.y) / 2;
      } else if (colIdx === 3) {
        y = positions[`lb-r3-${i}`].y;
      } else if (colIdx === 4) {
        const a = positions["lb-r4-0"];
        const b = positions["lb-r4-1"];
        y = (a.y + b.y) / 2;
      } else {
        y = positions["lb-r5-0"].y;
      }
      positions[matchId] = { x, y, w: CARD_W, h: CARD_H };
    }
  });

  // Connect UB -> UB, LB -> LB, UB Final -> GF, LB Final -> GF
  Object.values(matches).forEach((m) => {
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

  if (positions["gf-0"] && positions["gf-1"]) {
    const from = positions["gf-0"];
    const to = positions["gf-1"];
    connectors.push({
      id: "gf-0->gf-1",
      fromMatchId: "gf-0",
      toMatchId: "gf-1",
      teamId: matches["gf-1"]?.teamIds[1] || null,
      dashed: true,
      x1: from.x + from.w,
      y1: from.y + from.h / 2,
      x2: to.x,
      y2: to.y + to.h / 2,
    });
  }

  const allPos = Object.values(positions);
  const maxX = Math.max(...allPos.map((p) => p.x + p.w), 1200) + CANVAS_PAD_X;
  const maxY = Math.max(...allPos.map((p) => p.y + p.h), 800) + CANVAS_PAD_Y;

  return {
    positions,
    connectors,
    roundLabels,
    width: maxX,
    height: maxY,
    dividerY,
  };
}

export function createInitialBracketState(options = {}) {
  const teams = options.teams || createDefaultTeams(TEAM_COUNT);
  const format = options.format || "single";
  const seedingMode = options.seedingMode || "standard";
  const defaultBestOf = options.defaultBestOf || 3;
  const includeThirdPlace =
    options.includeThirdPlace !== undefined ? options.includeThirdPlace : true;
  const bracketReset =
    options.bracketReset !== undefined ? options.bracketReset : true;

  const matches =
    format === "double"
      ? buildDoubleEliminationMatches({
          teams,
          seedingMode,
          defaultBestOf,
          bracketReset,
        })
      : buildSingleEliminationMatches({
          teams,
          seedingMode,
          defaultBestOf,
          includeThirdPlace,
        });

  return {
    id: options.id || "",
    title: options.title || "Gió Cái Tôi Yêu — Bracket 16 Teams",
    format,
    seedingMode,
    defaultBestOf,
    includeThirdPlace,
    bracketReset,
    teams,
    matches,
    updatedAt: Date.now(),
  };
}
