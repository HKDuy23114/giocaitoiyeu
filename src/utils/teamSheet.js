import { TOURNAMENT_TEAMS } from "../data/tournamentTeams";

const SPREADSHEET_ID = "1xxdHGKmcdNwWaVKMFCGRpKvFGnPqjVv8pQCvLofQGss";
const TEAM_SHEET_NAME = "Team";

export const TEAM_SHEET_URL = `https://opensheet.elk.sh/${SPREADSHEET_ID}/${encodeURIComponent(
  TEAM_SHEET_NAME
)}`;
const GVIZ_TEAM_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(
  TEAM_SHEET_NAME
)}`;

const TEAM_CACHE_KEY = "hsr_tournament_teams_v1";
const TEAM_TTL_MS = 5 * 60 * 1000; // 5 minutes TTL across page navigations
const PRIMARY_TIMEOUT_MS = 6000;
const FALLBACK_TIMEOUT_MS = 5500;

let memoryTeamsCache = null;
let inflightTeamsPromise = null;

export function normalizeTeamName(name) {
  return String(name || "").trim().toLowerCase();
}

function compactKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "");
}

function isPlaceholderMember(value) {
  if (!value) return true;
  return /^[.\-–—_\s]+$/.test(value);
}

function isTeamNameKey(key) {
  const k = compactKey(key);
  return k === "tendoi" || k === "teamname" || k === "team" || k === "name" || k === "doi";
}

function parseTeamRows(rawRows) {
  if (!Array.isArray(rawRows)) return [];

  const byTeamKey = new Map();

  for (const row of rawRows) {
    if (!row || typeof row !== "object") continue;

    let teamName = "";
    const members = [];

    for (const [rawKey, rawVal] of Object.entries(row)) {
      const val = String(rawVal ?? "").trim();
      if (!val) continue;

      if (!teamName && isTeamNameKey(rawKey)) {
        teamName = val;
      } else if (!isTeamNameKey(rawKey)) {
        if (!isPlaceholderMember(val)) {
          members.push(val);
        }
      }
    }

    // Fallback: if no recognized team-name header was matched, use first non-empty column
    if (!teamName) {
      const entries = Object.values(row)
        .map((v) => String(v ?? "").trim())
        .filter(Boolean);
      if (entries.length === 0) continue;
      teamName = entries[0];
      members.length = 0;
      for (const val of entries.slice(1)) {
        if (!isPlaceholderMember(val)) {
          members.push(val);
        }
      }
    }

    const normKey = normalizeTeamName(teamName);
    if (!normKey || compactKey(teamName) === "tendoi") continue;

    const existing = byTeamKey.get(normKey);
    if (existing) {
      const seenMembers = new Set(existing.members.map((m) => m.toLowerCase()));
      for (const m of members) {
        if (!seenMembers.has(m.toLowerCase())) {
          seenMembers.add(m.toLowerCase());
          existing.members.push(m);
        }
      }
    } else {
      const uniqueMembers = [];
      const seenMembers = new Set();
      for (const m of members) {
        if (!seenMembers.has(m.toLowerCase())) {
          seenMembers.add(m.toLowerCase());
          uniqueMembers.push(m);
        }
      }
      byTeamKey.set(normKey, {
        name: teamName,
        members: uniqueMembers,
      });
    }
  }

  return Array.from(byTeamKey.values());
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function parseGvizTableToRows(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Invalid gviz response");
  }
  const payload = JSON.parse(text.slice(start, end + 1));
  const cols = payload?.table?.cols || [];
  const rows = payload?.table?.rows || [];
  if (rows.length === 0) return [];

  const colLabels = cols.map((col) => (col?.label || "").trim());
  const hasAnyLabel = colLabels.some(Boolean);

  let headers;
  let dataRows = rows;

  if (hasAnyLabel) {
    headers = cols.map((col, idx) => (col?.label || col?.id || `col_${idx}`).trim());
  } else {
    // Google Visualization may put the header row into rows[0] when cols[].label is empty
    const firstCells = rows[0]?.c || [];
    headers = cols.map((col, idx) => {
      const cellVal = firstCells[idx]?.f ?? firstCells[idx]?.v ?? "";
      return String(cellVal || col?.id || `col_${idx}`).trim();
    });
    dataRows = rows.slice(1);
  }

  return dataRows.map((row) => {
    const cells = row?.c || [];
    const obj = {};
    headers.forEach((header, idx) => {
      if (!header) return;
      const cell = cells[idx];
      const val = cell?.f ?? cell?.v ?? "";
      obj[header] = val != null ? String(val) : "";
    });
    return obj;
  });
}

async function fetchTeamsFromOpensheet() {
  const res = await fetchWithTimeout(TEAM_SHEET_URL, PRIMARY_TIMEOUT_MS);
  const raw = await res.json();
  const teams = parseTeamRows(raw);
  if (teams.length === 0) {
    throw new Error("Empty team sheet from opensheet");
  }
  return teams;
}

async function fetchTeamsFromGviz() {
  const res = await fetchWithTimeout(GVIZ_TEAM_URL, FALLBACK_TIMEOUT_MS);
  const text = await res.text();
  const rawRows = parseGvizTableToRows(text);
  const teams = parseTeamRows(rawRows);
  if (teams.length === 0) {
    throw new Error("Empty team sheet from gviz");
  }
  return teams;
}

function readTeamsCache() {
  if (memoryTeamsCache) return memoryTeamsCache;
  try {
    const raw = localStorage.getItem(TEAM_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.teams) && parsed.teams.length > 0) {
      memoryTeamsCache = {
        teams: parsed.teams,
        updatedAt: Number(parsed.updatedAt || 0),
      };
      return memoryTeamsCache;
    }
  } catch {
    // Ignore invalid cache
  }
  return null;
}

function writeTeamsCache(teams) {
  const entry = {
    teams,
    updatedAt: Date.now(),
  };
  memoryTeamsCache = entry;
  try {
    localStorage.setItem(TEAM_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  return entry;
}

export function findTournamentTeam(teams, teamName) {
  const target = normalizeTeamName(teamName);
  const source = Array.isArray(teams) && teams.length > 0 ? teams : getCachedTournamentTeams();
  if (!target) return null;
  return source.find((team) => normalizeTeamName(team?.name) === target) || null;
}

export function getCachedTournamentTeams() {
  const cached = readTeamsCache();
  if (cached?.teams?.length > 0) {
    return cached.teams;
  }
  return TOURNAMENT_TEAMS;
}

/**
 * Fetch live tournament teams from Google Sheets (`Team` tab) with
 * opensheet primary + Google Visualization JSON fallback + RAM/localStorage cache.
 */
export async function fetchTournamentTeams({ forceRefresh = false } = {}) {
  const cached = readTeamsCache();
  if (!forceRefresh && cached && Date.now() - cached.updatedAt < TEAM_TTL_MS) {
    return cached.teams;
  }

  if (!inflightTeamsPromise) {
    inflightTeamsPromise = fetchTeamsFromOpensheet()
      .catch(() => fetchTeamsFromGviz())
      .then((teams) => {
        writeTeamsCache(teams);
        return teams;
      })
      .catch(() => getCachedTournamentTeams())
      .finally(() => {
        inflightTeamsPromise = null;
      });
  }

  return inflightTeamsPromise;
}
