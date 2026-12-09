import { TOURNAMENT_TEAMS } from "../data/tournamentTeams";

export function normalizeTeamName(name) {
  return String(name || "").trim().toLowerCase();
}

export function findTournamentTeam(teams, teamName) {
  const target = normalizeTeamName(teamName);
  const source = Array.isArray(teams) && teams.length > 0 ? teams : TOURNAMENT_TEAMS;
  if (!target) return null;
  return source.find((team) => normalizeTeamName(team?.name) === target) || null;
}

export function getCachedTournamentTeams() {
  return TOURNAMENT_TEAMS;
}

/**
 * Return static tournament teams synchronously wrapped in a resolved Promise
 * so callers never issue network requests to Google Sheets.
 */
export async function fetchTournamentTeams() {
  return TOURNAMENT_TEAMS;
}
