export const CURRENT_DRAFT_FORMAT = "2-2-1-6";

export const FORMAT_2216 = {
  team1PickIndices: [4, 7, 11, 12, 15, 16, 19, 20],
  team2PickIndices: [5, 6, 10, 13, 14, 17, 18, 21],
  banIndices: [0, 1, 2, 3, 8, 9],
};

export const FORMAT_LEGACY_2414 = {
  team1PickIndices: [4, 7, 8, 11, 15, 16, 19, 20],
  team2PickIndices: [5, 6, 9, 10, 14, 17, 18, 21],
  banIndices: [0, 1, 2, 3, 12, 13],
};

/**
 * Resolves the ban/pick slot index layout for a room or matchHistory record.
 * New rooms/matches record `draftFormat: "2-2-1-6"`; older finalized matches
 * without that tag fall back to the legacy 2-4-1-4 layout unless `lineup`
 * already references slots 12/13 (which were bans in 2-4-1-4).
 */
export function resolveMatchDraftIndices(raw, { defaultLegacy = false } = {}) {
  if (raw?.draftFormat === CURRENT_DRAFT_FORMAT) {
    return FORMAT_2216;
  }
  const lineup = raw?.lineup;
  const assigned = [
    ...(Array.isArray(lineup?.team1?.node1) ? lineup.team1.node1 : []),
    ...(Array.isArray(lineup?.team1?.node2) ? lineup.team1.node2 : []),
    ...(Array.isArray(lineup?.team2?.node1) ? lineup.team2.node1 : []),
    ...(Array.isArray(lineup?.team2?.node2) ? lineup.team2.node2 : []),
  ];
  if (assigned.includes(12) || assigned.includes(13)) {
    return FORMAT_2216;
  }
  if (assigned.includes(8) || assigned.includes(9)) {
    return FORMAT_LEGACY_2414;
  }
  return defaultLegacy ? FORMAT_LEGACY_2414 : FORMAT_2216;
}
