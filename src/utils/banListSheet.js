const SPREADSHEET_ID = "1xxdHGKmcdNwWaVKMFCGRpKvFGnPqjVv8pQCvLofQGss";
const BAN_SHEET_NAME = "list ban";

// Ultra-lightweight CSV endpoint (~390 bytes) — ONLY fetched on manual "Làm mới Sheet" click
export const BAN_LIST_CSV_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(
  BAN_SHEET_NAME
)}`;
const BAN_LIST_GVIZ_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(
  BAN_SHEET_NAME
)}`;

const BAN_LIST_CACHE_KEY = "hsr_list_ban_manual_v1";
const BAN_FETCH_TIMEOUT_MS = 6500;

// Hardcoded season list (0ms, 0 automatic network requests)
export const SEASON_FALLBACK_BAN_LIST = [
  "Seele",
  "Welt",
  "Kafka",
  "Huohuo",
  "Sparkle",
  "Acheron",
  "Robin",
  "Firefly",
  "Sunday",
  "RMC",
  "The Herta",
  "Aglaea",
  "Tribbie",
  "Hyacine",
  "Castorice",
  "Archer",
  "Hysilens",
  "Cerydra",
  "Evernight",
  "DanHengPT",
  "Cyrene",
  "Dahlia",
  "Sparxie",
  "YaoGuang",
  "Ashveil",
  "EMC",
  "Silver Wolf 999",
  "Evanescia",
  "Mortenax Blade",
  "Himeko Nova",
  "Gilgamesh",
  "Rin Tohsaka",
  "Robin Summeretto",
  "Aventurine Waveflair",
  "Pearl",
  "Aha",
];

const SEASON_SIGNATURE = SEASON_FALLBACK_BAN_LIST.join("|");

const CHARACTER_KEY_ALIASES = {
  ashviel: "ashveil",
  thedahlia: "dahlia",
  danhengpt: "danhengpt",
  silverwolflv999: "silverwolf999",
  sw999: "silverwolf999",
  swlv999: "silverwolf999",
  robinsummer: "robinsummeretto",
  sobin: "robinsummeretto",
  waven: "aventurinewaveflair",
  aeonaha: "aha",
  trailblazerdestruction: "dmc",
  trailblazerpreservation: "pmc",
};

const HEADER_IGNORE_SET = new Set([
  "listban",
  "banlist",
  "character",
  "charactername",
  "tennhanvat",
  "nhanvat",
]);

let memoryCache = null;
let inflightPromise = null;

function compactKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

function normalizeLookupCandidates(rawName) {
  const base = compactKey(rawName);
  if (!base) return [];
  const candidates = [base];

  if (CHARACTER_KEY_ALIASES[base]) {
    candidates.push(CHARACTER_KEY_ALIASES[base]);
  }
  const withoutPrefix = base.replace(/^(the|aeon)/, "");
  if (withoutPrefix && withoutPrefix !== base) {
    candidates.push(withoutPrefix);
    if (CHARACTER_KEY_ALIASES[withoutPrefix]) {
      candidates.push(CHARACTER_KEY_ALIASES[withoutPrefix]);
    }
  }
  const withoutLv = base.replace(/lv(\d+)$/, "$1");
  if (withoutLv !== base) {
    candidates.push(withoutLv);
  }
  return candidates;
}

function extractStemKey(assetPath) {
  if (!assetPath || typeof assetPath !== "string") return "";
  const file = assetPath.trim().split("/").pop() || "";
  const stem = file
    .replace(/Full\.(png|jpg|jpeg|webp)$/i, "")
    .replace(/\.(png|jpg|jpeg|webp)$/i, "");
  return compactKey(stem);
}

function sanitizeBanNameList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of list) {
    const clean = String(raw ?? "")
      .replace(/^"+|"+$/g, "")
      .trim();
    if (!clean) continue;
    const key = compactKey(clean);
    if (!key || HEADER_IGNORE_SET.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export function parseBanListCsv(csvText) {
  if (!csvText || typeof csvText !== "string") return [];
  const lines = csvText.split(/\r?\n/);
  const values = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let firstCell = trimmed;
    if (trimmed.startsWith('"')) {
      const endQuote = trimmed.indexOf('"', 1);
      firstCell =
        endQuote > 0 ? trimmed.slice(1, endQuote) : trimmed.replace(/^"+|"+$/g, "");
    } else {
      const commaIdx = trimmed.indexOf(",");
      if (commaIdx !== -1) firstCell = trimmed.slice(0, commaIdx);
    }
    values.push(firstCell);
  }
  return sanitizeBanNameList(values);
}

function parseBanListGvizJson(rawText) {
  const start = rawText.indexOf("{");
  const end = rawText.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return [];
  const json = JSON.parse(rawText.slice(start, end + 1));
  const cols = json?.table?.cols || [];
  const rows = json?.table?.rows || [];
  const values = [];

  const firstLabel = cols[0]?.label ? String(cols[0].label).trim() : "";
  if (firstLabel && !HEADER_IGNORE_SET.has(compactKey(firstLabel))) {
    values.push(firstLabel);
  }
  for (const row of rows) {
    const val = row?.c?.[0]?.v ?? row?.c?.[0]?.f ?? "";
    if (val != null) values.push(String(val));
  }
  return sanitizeBanNameList(values);
}

function readManualSyncedBanList() {
  if (memoryCache && Array.isArray(memoryCache.names) && memoryCache.names.length > 0) {
    return memoryCache;
  }
  try {
    const raw = localStorage.getItem(BAN_LIST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.seasonSignature !== SEASON_SIGNATURE) {
      localStorage.removeItem(BAN_LIST_CACHE_KEY);
      return null;
    }
    const names = sanitizeBanNameList(parsed?.names);
    if (names.length > 0) {
      memoryCache = {
        names,
        updatedAt: Number(parsed?.updatedAt || 0),
      };
      return memoryCache;
    }
  } catch {
    // Ignore invalid storage JSON
  }
  return null;
}

function writeManualSyncedBanList(names) {
  const entry = {
    names,
    seasonSignature: SEASON_SIGNATURE,
    updatedAt: Date.now(),
  };
  memoryCache = entry;
  try {
    localStorage.setItem(BAN_LIST_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  return entry;
}

export function getInitialBanWheelNames() {
  const manualSynced = readManualSyncedBanList();
  return manualSynced ? manualSynced.names : SEASON_FALLBACK_BAN_LIST;
}

async function fetchWithTimeout(url, signal) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), BAN_FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();

  if (signal) {
    if (signal.aborted) {
      clearTimeout(timerId);
      throw new DOMException("Aborted", "AbortError");
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timerId);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

async function fetchLiveBanNames(signal) {
  try {
    const csvText = await fetchWithTimeout(BAN_LIST_CSV_URL, signal);
    const parsed = parseBanListCsv(csvText);
    if (parsed.length > 0) return parsed;
  } catch (err) {
    if (err?.name === "AbortError" || signal?.aborted) throw err;
  }

  const gvizText = await fetchWithTimeout(BAN_LIST_GVIZ_URL, signal);
  const parsedJson = parseBanListGvizJson(gvizText);
  if (parsedJson.length === 0) {
    throw new Error("Empty list ban sheet");
  }
  return parsedJson;
}

/**
 * Season-static by default (0 automatic network requests).
 * Only fetches Google Sheet "list ban" when `forceRefresh` is explicitly true (Host clicked "Làm mới Sheet").
 */
export async function loadBanWheelList({ forceRefresh = false, signal } = {}) {
  if (!forceRefresh) {
    return {
      names: getInitialBanWheelNames(),
      updatedAt: memoryCache?.updatedAt || 0,
      source: "static",
    };
  }

  if (!inflightPromise) {
    inflightPromise = fetchLiveBanNames(signal)
      .then((liveNames) => {
        const saved = writeManualSyncedBanList(liveNames);
        return {
          names: saved.names,
          updatedAt: saved.updatedAt,
          source: "live",
        };
      })
      .finally(() => {
        inflightPromise = null;
      });
  }

  return inflightPromise;
}

export function resolveBanListCharacters(banNames, characters) {
  const safeNames =
    Array.isArray(banNames) && banNames.length > 0
      ? banNames
      : SEASON_FALLBACK_BAN_LIST;

  const byKey = new Map();
  const byStem = new Map();

  if (Array.isArray(characters)) {
    for (const char of characters) {
      if (!char?.characterName) continue;
      for (const candidate of normalizeLookupCandidates(char.characterName)) {
        if (!byKey.has(candidate)) byKey.set(candidate, char);
      }
      const iconStem = extractStemKey(char.imageIcon);
      if (iconStem && !byStem.has(iconStem)) byStem.set(iconStem, char);
      const fullStem = extractStemKey(char.imageFull);
      if (fullStem && !byStem.has(fullStem)) byStem.set(fullStem, char);
    }
  }

  const seenCanonical = new Set();
  const resolved = [];

  for (const rawName of safeNames) {
    const candidates = normalizeLookupCandidates(rawName);
    let matched = null;

    for (const key of candidates) {
      matched = byKey.get(key) || byStem.get(key) || null;
      if (matched) break;
    }

    const canonicalName = matched?.characterName || rawName;
    const dedupeKey = compactKey(canonicalName);
    if (!dedupeKey || seenCanonical.has(dedupeKey)) continue;
    seenCanonical.add(dedupeKey);

    if (matched) {
      resolved.push({
        ...matched,
        sheetBanLabel: rawName,
      });
    } else {
      const slug = String(rawName).trim().replace(/\s+/g, "");
      resolved.push({
        characterName: rawName,
        sheetBanLabel: rawName,
        rarity: 5,
        E0: 0,
        imageIcon: slug ? `images/characters/icons/${slug}.webp` : "",
        imageFull: slug ? `images/characters/full/${slug}Full.webp` : "",
      });
    }
  }

  return resolved;
}
