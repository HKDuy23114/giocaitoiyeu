import vi from "./vi";
import en from "./en";

export const TRANSLATIONS = { vi, en };

function getNestedValue(obj, path) {
  if (!obj || !path) return undefined;
  const parts = path.split(".");
  let current = obj;
  for (let i = 0; i < parts.length; i += 1) {
    if (current == null || typeof current !== "object") return undefined;
    current = current[parts[i]];
  }
  return current;
}

export function translate(lang, key, params) {
  const dict = TRANSLATIONS[lang] || vi;
  let value = getNestedValue(dict, key);
  if (value === undefined && lang !== "vi") {
    value = getNestedValue(vi, key);
  }
  if (typeof value !== "string") {
    return key;
  }
  if (!params) return value;
  return value.replace(/\{(\w+)\}/g, (match, token) =>
    Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match
  );
}
