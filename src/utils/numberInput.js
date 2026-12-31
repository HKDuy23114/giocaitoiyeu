/**
 * Parse a signed decimal value from user input or persisted data.
 * Accepts both '.' and ',' as decimal separators (e.g. "-0.6", "-0,6").
 */
export function parseSignedDecimal(rawValue, fallback = 0) {
  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue)) return fallback;
    return rawValue === 0 ? 0 : rawValue;
  }

  const trimmed = String(rawValue ?? "").trim();
  if (!trimmed) return fallback;

  const normalized = trimmed.replace(/,/g, ".");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed === 0 ? 0 : parsed;
}
