import { resolveMatchDraftIndices } from "./draftFormat";

function computePointsFromDraft(draft, pickIndices) {
  let totalCost = 0;
  let pickedCount = 0;
  pickIndices.forEach((idx) => {
    const c = draft?.[idx];
    if (!c) return;
    pickedCount += 1;
    const eidolonKey = "point" + (c.eidolon || "E0");
    totalCost += Number(c[eidolonKey] ?? 0);
    if (c.lightCone && c.superimposition) {
      totalCost += Number(c.lightCone[c.superimposition] ?? 0);
    }
  });
  const basePoint = pickedCount > 0 ? (totalCost - 30) / 5 : 0;
  return { basePoint };
}

/**
 * Computes per-character win rate map (keyed by lowercase characterName)
 * from official finalized matches in `matchHistory` and `rooms`.
 */
export function computeCharacterWinRates(archivedMatches = {}, activeFinalizedRooms = {}) {
  const merged = new Map();

  Object.entries(activeFinalizedRooms || {}).forEach(([id, data]) => {
    const isOfficial = Boolean(data?.isOfficial || data?.matchResult?.isOfficial);
    if (isOfficial) merged.set(id, data);
  });

  Object.entries(archivedMatches || {}).forEach(([id, data]) => {
    if (!data || data.isOfficial === false) return;
    merged.set(id, data);
  });

  const charMap = new Map();

  merged.forEach((raw) => {
    const draft = Array.isArray(raw.draft) ? raw.draft : [];
    const mr = raw.matchResult || {};
    const { team1PickIndices, team2PickIndices } = resolveMatchDraftIndices(raw, {
      defaultLegacy: true,
    });

    const t1Base = raw.team1Stats?.basePoint ?? computePointsFromDraft(draft, team1PickIndices).basePoint;
    const t2Base = raw.team2Stats?.basePoint ?? computePointsFromDraft(draft, team2PickIndices).basePoint;

    const t1TotalPoint =
      raw.team1Stats?.totalPoint ??
      t1Base +
        Number(mr.team1?.firstHalf ?? 0) +
        Number(mr.team1?.secondHalf ?? 0) +
        Number(mr.team1?.deaths ?? 0) +
        Number(mr.team1?.penalty ?? 0);

    const t2TotalPoint =
      raw.team2Stats?.totalPoint ??
      t2Base +
        Number(mr.team2?.firstHalf ?? 0) +
        Number(mr.team2?.secondHalf ?? 0) +
        Number(mr.team2?.deaths ?? 0) +
        Number(mr.team2?.penalty ?? 0);

    const team1Name = String(raw.team1Name || "Team 1").trim();
    const team2Name = String(raw.team2Name || "Team 2").trim();

    const winner =
      raw.winner ||
      (t1TotalPoint < t2TotalPoint
        ? team1Name
        : t2TotalPoint < t1TotalPoint
        ? team2Name
        : "DRAW");

    const t1Won = winner !== "DRAW" && winner === team1Name;
    const t2Won = winner !== "DRAW" && winner === team2Name;

    const recordPicks = (indices, won, lost) => {
      indices.forEach((idx) => {
        const char = draft[idx];
        const name = String(char?.characterName || "").trim();
        if (!name) return;
        const key = name.toLowerCase();
        if (!charMap.has(key)) {
          charMap.set(key, { picks: 0, wins: 0, losses: 0, winRate: 0 });
        }
        const entry = charMap.get(key);
        entry.picks += 1;
        if (won) entry.wins += 1;
        else if (lost) entry.losses += 1;
      });
    };

    recordPicks(team1PickIndices, t1Won, t2Won);
    recordPicks(team2PickIndices, t2Won, t1Won);
  });

  charMap.forEach((entry) => {
    const decided = entry.wins + entry.losses;
    entry.winRate = decided > 0 ? (entry.wins / decided) * 100 : 0;
  });

  return charMap;
}
