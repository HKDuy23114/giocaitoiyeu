import STATIC_CHARACTERS from "../data/charactersCatalog.json";
import STATIC_LIGHTCONES from "../data/lightconesCatalog.json";
import { normalizeAssetPath } from "./assets";

const SPREADSHEET_ID = "1xxdHGKmcdNwWaVKMFCGRpKvFGnPqjVv8pQCvLofQGss";

export const CHAR_SHEET_URL = `https://opensheet.elk.sh/${SPREADSHEET_ID}/characters`;
export const LC_SHEET_URL = `https://opensheet.elk.sh/${SPREADSHEET_ID}/lightcones`;

const GVIZ_CHAR_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=characters`;
const GVIZ_LC_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=lightcones`;

const BALANCE_CACHE_KEY = "hsr_balance_sheet_v3";
const BALANCE_TTL_MS = 10 * 60 * 1000; // 10 minutes TTL across page navigations
const PRIMARY_TIMEOUT_MS = 6000;
const FALLBACK_TIMEOUT_MS = 5500;
const RETRY_DELAY_MS = 12000;

const CHAR_COST_TIERS = ["E0", "E1", "E2", "E3", "E4", "E5", "E6"];
const LC_COST_TIERS = ["S1", "S2", "S3", "S4", "S5"];

// Pre-index static metadata catalogs once at module load for O(1) lookup
const STATIC_CHAR_BY_NAME = new Map();
for (const c of STATIC_CHARACTERS) {
  if (c?.characterName) {
    STATIC_CHAR_BY_NAME.set(c.characterName.trim().toLowerCase(), c);
  }
}

const STATIC_LC_BY_NAME = new Map();
const STATIC_LC_BY_OWNER = new Map();
for (const lc of STATIC_LIGHTCONES) {
  if (lc?.lightConeName) {
    STATIC_LC_BY_NAME.set(lc.lightConeName.trim().toLowerCase(), lc);
  }
  if (lc?.characterName) {
    const ownerKey = lc.characterName.trim().toLowerCase();
    if (!STATIC_LC_BY_OWNER.has(ownerKey)) {
      STATIC_LC_BY_OWNER.set(ownerKey, lc);
    }
  }
}

// In-memory RAM cache so switching /draft <-> /calculator <-> /data takes 0ms and 0 localStorage parses
let memoryBalanceCache = null;
let inflightLivePromise = null;

export function normalizeSheetRows(rows, { coerceNumbers = false } = {}) {
  if (!Array.isArray(rows)) return [];
  return rows.map((item) => {
    const clean = {};
    Object.keys(item || {}).forEach((key) => {
      const cleanKey = key.trim();
      let value = item[key];
      if (coerceNumbers && value !== "" && value != null && !isNaN(value)) {
        value = Number(value);
      }
      clean[cleanKey] = value;
    });
    return clean;
  });
}

function mergeCharactersWithCatalog(rawRows, { fromGviz = false } = {}) {
  const cleaned = normalizeSheetRows(rawRows);
  const out = [];

  for (const row of cleaned) {
    const name = String(row.characterName || "").trim();
    if (!name) continue;
    const base = STATIC_CHAR_BY_NAME.get(name.toLowerCase()) || null;
    const slug = name.replace(/\s+/g, "");

    const merged = {
      ...(base || {}),
      ...row,
      characterName: name,
      rarity:
        row.rarity !== undefined && String(row.rarity).trim() !== ""
          ? row.rarity
          : base?.rarity ?? 5,
      imageIcon:
        normalizeAssetPath(String(row.imageIcon || "").trim()) ||
        base?.imageIcon ||
        (slug ? `images/characters/icons/${slug}.webp` : ""),
      imageFull:
        normalizeAssetPath(String(row.imageFull || "").trim()) ||
        base?.imageFull ||
        (slug ? `images/characters/full/${slug}Full.webp` : ""),
      element: String(row.element || "").trim() || base?.element || "",
      path: String(row.path || "").trim() || base?.path || "",
    };

    for (const tier of CHAR_COST_TIERS) {
      const rawVal = row[tier];
      if (rawVal !== undefined && String(rawVal).trim() !== "") {
        merged[tier] = rawVal;
      } else if (fromGviz && base && base[tier] === 0.5) {
        // Heal "0.5" text cells that Google Visualization JSON drops to empty in numeric columns
        merged[tier] = "0.5";
      } else {
        merged[tier] = 0;
      }
    }

    out.push(merged);
  }

  return out;
}

function mergeLightConesWithCatalog(rawRows, { fromGviz = false } = {}) {
  const cleaned = normalizeSheetRows(rawRows);
  const out = [];

  for (const row of cleaned) {
    const lcName = String(row.lightConeName || "").trim();
    const ownerName = String(row.characterName || "").trim();
    if (!lcName && !ownerName) continue;

    const base =
      (lcName && STATIC_LC_BY_NAME.get(lcName.toLowerCase())) ||
      (ownerName && STATIC_LC_BY_OWNER.get(ownerName.toLowerCase())) ||
      null;
    const slug = ownerName.replace(/\s+/g, "");

    const merged = {
      ...(base || {}),
      ...row,
      characterName: ownerName || base?.characterName || "",
      lightConeName: lcName || base?.lightConeName || ownerName,
      imageUrl:
        normalizeAssetPath(String(row.imageUrl || "").trim()) ||
        base?.imageUrl ||
        (slug ? `images/lightcones/${slug}LC.webp` : ""),
      path: String(row.path || "").trim() || base?.path || "",
    };

    for (const tier of LC_COST_TIERS) {
      const rawVal = row[tier];
      if (rawVal !== undefined && String(rawVal).trim() !== "") {
        merged[tier] = rawVal;
      } else if (fromGviz && base && base[tier] === 0.5) {
        merged[tier] = "0.5";
      } else {
        merged[tier] = 0;
      }
    }

    out.push(merged);
  }

  return out;
}

async function fetchWithTimeout(url, timeoutMs = PRIMARY_TIMEOUT_MS, externalSignal) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timerId);
      throw new DOMException("Aborted", "AbortError");
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res;
  } finally {
    clearTimeout(timerId);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export async function fetchJsonWithTimeout(
  url,
  timeoutMs = PRIMARY_TIMEOUT_MS,
  externalSignal
) {
  const res = await fetchWithTimeout(url, timeoutMs, externalSignal);
  return res.json();
}

function parseGvizTableToRows(rawText) {
  const start = rawText.indexOf("{");
  const end = rawText.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return [];

  const json = JSON.parse(rawText.slice(start, end + 1));
  const cols = json?.table?.cols || [];
  const rows = json?.table?.rows || [];
  const headers = cols.map((col, idx) => (col?.label || col?.id || `col_${idx}`).trim());

  return rows.map((row) => {
    const cells = row?.c || [];
    const obj = {};
    headers.forEach((header, idx) => {
      const cell = cells[idx];
      const val = cell?.f ?? cell?.v ?? "";
      obj[header] = val != null ? String(val) : "";
    });
    return obj;
  });
}

async function fetchLiveFromOpensheet() {
  const [charRaw, lcRaw] = await Promise.all([
    fetchJsonWithTimeout(CHAR_SHEET_URL, PRIMARY_TIMEOUT_MS),
    fetchJsonWithTimeout(LC_SHEET_URL, PRIMARY_TIMEOUT_MS),
  ]);
  if (!Array.isArray(charRaw) || !Array.isArray(lcRaw) || charRaw.length === 0) {
    throw new Error("Invalid opensheet payload");
  }
  return {
    characters: mergeCharactersWithCatalog(charRaw, { fromGviz: false }),
    lightcones: mergeLightConesWithCatalog(lcRaw, { fromGviz: false }),
  };
}

async function fetchLiveFromGviz() {
  const [charRes, lcRes] = await Promise.all([
    fetchWithTimeout(GVIZ_CHAR_URL, FALLBACK_TIMEOUT_MS),
    fetchWithTimeout(GVIZ_LC_URL, FALLBACK_TIMEOUT_MS),
  ]);
  const [charText, lcText] = await Promise.all([charRes.text(), lcRes.text()]);
  const charRaw = parseGvizTableToRows(charText);
  const lcRaw = parseGvizTableToRows(lcText);
  if (charRaw.length === 0 || lcRaw.length === 0) {
    throw new Error("Invalid gviz payload");
  }
  return {
    characters: mergeCharactersWithCatalog(charRaw, { fromGviz: true }),
    lightcones: mergeLightConesWithCatalog(lcRaw, { fromGviz: true }),
  };
}

function readBalanceCache() {
  if (memoryBalanceCache) return memoryBalanceCache;
  try {
    const raw = localStorage.getItem(BALANCE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed?.characters) &&
      parsed.characters.length > 0 &&
      Array.isArray(parsed?.lightcones) &&
      parsed.lightcones.length > 0
    ) {
      memoryBalanceCache = {
        characters: parsed.characters,
        lightcones: parsed.lightcones,
        updatedAt: Number(parsed.updatedAt || 0),
      };
      return memoryBalanceCache;
    }
  } catch {
    // Ignore invalid cache
  }
  return null;
}

function writeBalanceCache(characters, lightcones) {
  const entry = {
    characters,
    lightcones,
    updatedAt: Date.now(),
  };
  memoryBalanceCache = entry;
  try {
    localStorage.setItem(BALANCE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  return entry;
}

function fetchLiveDeduplicated() {
  if (!inflightLivePromise) {
    inflightLivePromise = fetchLiveFromOpensheet()
      .catch(() => fetchLiveFromGviz())
      .then((merged) => {
        writeBalanceCache(merged.characters, merged.lightcones);
        return merged;
      })
      .finally(() => {
        inflightLivePromise = null;
      });
  }
  return inflightLivePromise;
}

/**
 * Load balance data with:
 * 1) Instant 0ms RAM / localStorage / Static Catalog hydration (zero blank loading state)
 * 2) 10-minute TTL across page navigations (/draft <-> /calculator <-> /data make 0 extra requests)
 * 3) Static metadata catalog base (images, rarity, element, path auto-filled in code) + live Sheet Cost overrides
 * 4) Explicit `forceRefresh: true` option when users click "Làm mới bảng điểm"
 */
export async function loadBalanceSheet({
  onData,
  onLoadingChange,
  onRefreshingChange,
  coerceNumbers = false,
  forceRefresh = false,
  signal,
}) {
  const cached = readBalanceCache();
  const now = Date.now();

  if (cached) {
    onData({
      characters: normalizeSheetRows(cached.characters, { coerceNumbers }),
      lightcones: normalizeSheetRows(cached.lightcones, { coerceNumbers }),
      usingFallback: false,
      fromCache: true,
      updatedAt: cached.updatedAt,
    });
    onLoadingChange?.(false);

    if (!forceRefresh && now - cached.updatedAt < BALANCE_TTL_MS) {
      onRefreshingChange?.(false);
      return true;
    }
  } else {
    // Instant 0ms first render from bundled static season catalog while live Cost sync runs
    onData({
      characters: normalizeSheetRows(STATIC_CHARACTERS, { coerceNumbers }),
      lightcones: normalizeSheetRows(STATIC_LIGHTCONES, { coerceNumbers }),
      usingFallback: false,
      fromCache: true,
      updatedAt: 0,
    });
    onLoadingChange?.(false);
  }

  onRefreshingChange?.(true);

  const trySync = async () => {
    try {
      const live = await fetchLiveDeduplicated();
      if (signal?.aborted) return true;
      onData({
        characters: normalizeSheetRows(live.characters, { coerceNumbers }),
        lightcones: normalizeSheetRows(live.lightcones, { coerceNumbers }),
        usingFallback: false,
        fromCache: false,
        updatedAt: memoryBalanceCache?.updatedAt || Date.now(),
      });
      return true;
    } catch {
      return false;
    }
  };

  const ok = await trySync();
  if (signal?.aborted) return ok;

  onLoadingChange?.(false);
  onRefreshingChange?.(false);

  if (!ok) {
    if (!cached) {
      onData({
        characters: normalizeSheetRows(STATIC_CHARACTERS, { coerceNumbers }),
        lightcones: normalizeSheetRows(STATIC_LIGHTCONES, { coerceNumbers }),
        usingFallback: true,
        fromCache: false,
        updatedAt: 0,
      });
    }

    if (!forceRefresh) {
      const scheduleRetry = () => {
        if (signal?.aborted) return;
        const onOnline = async () => {
          window.removeEventListener("online", onOnline);
          if (!signal?.aborted) await trySync();
        };
        window.addEventListener("online", onOnline);

        const retryTimer = setTimeout(async () => {
          window.removeEventListener("online", onOnline);
          if (signal?.aborted) return;
          const retriedOk = await trySync();
          if (!retriedOk && !signal?.aborted) {
            scheduleRetry();
          }
        }, RETRY_DELAY_MS);

        signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(retryTimer);
            window.removeEventListener("online", onOnline);
          },
          { once: true }
        );
      };
      scheduleRetry();
    }
  }

  return ok;
}
