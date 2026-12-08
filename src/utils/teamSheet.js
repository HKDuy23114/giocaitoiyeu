const TEAMS_SHEET_ID = "1xxdHGKmcdNwWaVKMFCGRpKvFGnPqjVv8pQCvLofQGss";
const TEAMS_SHEET_GID = "394855703";
const TEAMS_CACHE_KEY = "hsr_tournament_teams_v1";
const TEAMS_TIMEOUT_MS = 15000;

export const TEAMS_SHEET_GVIZ_URL = `https://docs.google.com/spreadsheets/d/${TEAMS_SHEET_ID}/gviz/tq?tqx=out:json&gid=${TEAMS_SHEET_GID}`;

/**
 * Parse Google Visualization API (`gviz/tq`) response text into team objects.
 * Each item has `{ name, members }`.
 */
export function parseTeamsGvizResponse(rawText) {
  const start = rawText.indexOf("{");
  const end = rawText.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }

  const json = JSON.parse(rawText.slice(start, end + 1));
  const rows = json?.table?.rows;
  if (!Array.isArray(rows)) return [];

  const seen = new Set();
  const teams = [];

  for (const row of rows) {
    const cells = row?.c || [];
    const rawName = cells[0]?.v != null ? String(cells[0].v).trim() : "";
    if (!rawName || rawName.toLowerCase() === "tên đội") continue;

    const dedupeKey = rawName.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const members = cells
      .slice(1)
      .flatMap((cell) =>
        cell?.v != null ? String(cell.v).split(/[,;\n]+/) : []
      )
      .map((val) => val.trim())
      .filter(Boolean);

    teams.push({
      name: rawName,
      members,
    });
  }

  return teams;
}

export function normalizeTeamName(name) {
  return String(name || "").trim().toLowerCase();
}

export function findTournamentTeam(teams, teamName) {
  const target = normalizeTeamName(teamName);
  if (!target || !Array.isArray(teams)) return null;
  return teams.find((team) => normalizeTeamName(team?.name) === target) || null;
}

export function getCachedTournamentTeams() {
  try {
    const raw = localStorage.getItem(TEAMS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.teams) ? parsed.teams : [];
  } catch {
    return [];
  }
}

function writeTeamsCache(teams) {
  try {
    localStorage.setItem(
      TEAMS_CACHE_KEY,
      JSON.stringify({ teams, updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Fetch the tournament teams list configured in Google Sheets with a 4.5s timeout
 * and localStorage cache for weak-network resilience.
 */
export async function fetchTournamentTeams(externalSignal) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), TEAMS_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timerId);
      throw new DOMException("Aborted", "AbortError");
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(TEAMS_SHEET_GVIZ_URL, {
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    const teams = parseTeamsGvizResponse(text);
    if (teams.length > 0) {
      writeTeamsCache(teams);
    }
    return teams;
  } finally {
    clearTimeout(timerId);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}
