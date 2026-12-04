const SPREADSHEET_ID = "1xxdHGKmcdNwWaVKMFCGRpKvFGnPqjVv8pQCvLofQGss";

export const CHAR_SHEET_URL = `https://opensheet.elk.sh/${SPREADSHEET_ID}/characters`;
export const LC_SHEET_URL = `https://opensheet.elk.sh/${SPREADSHEET_ID}/lightcones`;

const GVIZ_CHAR_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=characters`;
const GVIZ_LC_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?tqx=out:json&sheet=lightcones`;

const BALANCE_CACHE_KEY = "hsr_balance_sheet_v1";
const SHEET_TIMEOUT_MS = 15000;
const RETRY_DELAY_MS = 10000;

export function normalizeSheetRows(rows, { coerceNumbers = false } = {}) {
  if (!Array.isArray(rows)) return [];
  return rows.map((item) => {
    const clean = {};
    Object.keys(item || {}).forEach((key) => {
      const cleanKey = key.trim();
      let value = item[key];
      if (coerceNumbers && !isNaN(value) && value !== "") {
        value = Number(value);
      }
      clean[cleanKey] = value;
    });
    return clean;
  });
}

async function fetchWithTimeout(url, timeoutMs = SHEET_TIMEOUT_MS, externalSignal) {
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

export async function fetchJsonWithTimeout(url, timeoutMs = SHEET_TIMEOUT_MS, externalSignal) {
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
      // Prefer formatted display text (cell.f) so Sheets decimals/dates match opensheet
      const val = cell?.f ?? cell?.v ?? "";
      obj[header] = val != null ? String(val) : "";
    });
    return obj;
  });
}

async function fetchLiveFromOpensheet(signal) {
  const [charRaw, lcRaw] = await Promise.all([
    fetchJsonWithTimeout(CHAR_SHEET_URL, SHEET_TIMEOUT_MS, signal),
    fetchJsonWithTimeout(LC_SHEET_URL, SHEET_TIMEOUT_MS, signal),
  ]);
  if (!Array.isArray(charRaw) || !Array.isArray(lcRaw) || charRaw.length === 0) {
    throw new Error("Invalid opensheet payload");
  }
  return { charRaw, lcRaw };
}

async function fetchLiveFromGviz(signal) {
  const [charRes, lcRes] = await Promise.all([
    fetchWithTimeout(GVIZ_CHAR_URL, SHEET_TIMEOUT_MS, signal),
    fetchWithTimeout(GVIZ_LC_URL, SHEET_TIMEOUT_MS, signal),
  ]);
  const [charText, lcText] = await Promise.all([charRes.text(), lcRes.text()]);
  const charRaw = parseGvizTableToRows(charText);
  const lcRaw = parseGvizTableToRows(lcText);
  if (charRaw.length === 0 || lcRaw.length === 0) {
    throw new Error("Invalid gviz payload");
  }
  return { charRaw, lcRaw };
}

function readBalanceCache() {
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
      return parsed;
    }
  } catch {
    // Ignore invalid cache
  }
  return null;
}

function writeBalanceCache(characters, lightcones) {
  try {
    localStorage.setItem(
      BALANCE_CACHE_KEY,
      JSON.stringify({
        characters,
        lightcones,
        updatedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchLocalFallback(signal) {
  const [chars, lcs] = await Promise.all([
    fetchJsonWithTimeout("/data/characters.json", SHEET_TIMEOUT_MS, signal),
    fetchJsonWithTimeout("/data/lightcones.json", SHEET_TIMEOUT_MS, signal),
  ]);
  return { chars, lcs };
}

/**
 * Load balance data with:
 * 1) Instant localStorage cache hydration (0ms on repeat visits)
 * 2) Primary live fetch via opensheet.elk.sh (15s timeout)
 * 3) Direct Google Sheets gviz/tq fallback (15s timeout) if opensheet fails/times out
 * 4) Static JSON emergency fallback + automatic background retry after 10s or when back online
 */
export async function loadBalanceSheet({
  onData,
  onLoadingChange,
  coerceNumbers = false,
  signal,
}) {
  const cached = readBalanceCache();
  let hasRenderedData = false;

  if (cached) {
    hasRenderedData = true;
    onData({
      characters: normalizeSheetRows(cached.characters, { coerceNumbers }),
      lightcones: normalizeSheetRows(cached.lightcones, { coerceNumbers }),
      usingFallback: false,
      fromCache: true,
    });
    onLoadingChange(false);
  } else {
    onLoadingChange(true);
  }

  const applyLive = ({ charRaw, lcRaw }) => {
    if (signal?.aborted) return;
    writeBalanceCache(charRaw, lcRaw);
    hasRenderedData = true;
    onData({
      characters: normalizeSheetRows(charRaw, { coerceNumbers }),
      lightcones: normalizeSheetRows(lcRaw, { coerceNumbers }),
      usingFallback: false,
      fromCache: false,
    });
  };

  const tryFetchLive = async () => {
    try {
      const live = await fetchLiveFromOpensheet(signal);
      applyLive(live);
      return true;
    } catch {
      if (signal?.aborted) return false;
      try {
        const gvizLive = await fetchLiveFromGviz(signal);
        applyLive(gvizLive);
        return true;
      } catch {
        return false;
      }
    }
  };

  const ok = await tryFetchLive();
  if (signal?.aborted) return;

  if (!ok && !hasRenderedData) {
    try {
      const { chars, lcs } = await fetchLocalFallback(signal);
      if (signal?.aborted) return;
      hasRenderedData = true;
      onData({
        characters: normalizeSheetRows(chars, { coerceNumbers }),
        lightcones: normalizeSheetRows(lcs, { coerceNumbers }),
        usingFallback: true,
        fromCache: false,
      });
    } catch (fallbackErr) {
      console.error("Không thể đọc dữ liệu dự phòng:", fallbackErr);
    }
  }

  if (!signal?.aborted) {
    onLoadingChange(false);
  }

  // If both live sources failed, keep retrying in background (on reconnect or after 10s)
  if (!ok && !signal?.aborted) {
    const scheduleRetry = () => {
      if (signal?.aborted) return;
      const onOnline = async () => {
        window.removeEventListener("online", onOnline);
        if (!signal?.aborted) await tryFetchLive();
      };
      window.addEventListener("online", onOnline);

      const retryTimer = setTimeout(async () => {
        window.removeEventListener("online", onOnline);
        if (signal?.aborted) return;
        const retriedOk = await tryFetchLive();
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
