const LEGACY_BOSS_FILES = new Set(["DS.webp", "Nikador.webp", "Pompom.webp"]);
const LEGACY_LIGHTCONE_FILES = new Set(["DDD.png", "GilxSaber.png", "RinxArcher.png"]);
const LEGACY_UI_FILES = new Set([
  "BackgroundGioCai.jpg",
  "LogoGC.png",
  "Graphia.png",
  "Graphia2.png",
  "HGTL.png",
  "HGTL2.png",
  "SparxieCon.png",
  "SparxieCon2.png",
]);

/**
 * Normalizes legacy flat asset paths (from Google Sheets or existing Firebase rooms)
 * to the restructured public/images/* and public/videos/* layout.
 */
export function normalizeAssetPath(src) {
  if (!src || typeof src !== "string") return "";
  const trimmed = src.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("data:")) {
    return trimmed;
  }

  const hasLeadingSlash = trimmed.startsWith("/");
  const clean = trimmed.replace(/^\/+/, "");

  let mapped = clean;

  if (clean.startsWith("Icon/")) {
    mapped = `images/icons/${clean.slice("Icon/".length)}`;
  } else if (clean.startsWith("HSR_Videos/")) {
    const file = clean.slice("HSR_Videos/".length);
    mapped = `videos/characters/${file.replace(/\.mp4$/i, ".webm")}`;
  } else if (clean.startsWith("images/nanoka_bg/")) {
    mapped = `images/characters/bg/${clean.slice("images/nanoka_bg/".length)}`;
  } else if (clean.startsWith("images/") && !clean.slice("images/".length).includes("/")) {
    const file = clean.slice("images/".length);
    if (LEGACY_BOSS_FILES.has(file)) {
      mapped = `images/bosses/${file}`;
    } else if (LEGACY_UI_FILES.has(file)) {
      mapped = `images/ui/${file}`;
    } else if (LEGACY_LIGHTCONE_FILES.has(file) || /LC\.png$/i.test(file)) {
      mapped = `images/lightcones/${file}`;
    } else if (/Full\.png$/i.test(file)) {
      mapped = `images/characters/full/${file}`;
    } else if (/\.png$/i.test(file)) {
      mapped = `images/characters/icons/${file}`;
    }
  }

  return hasLeadingSlash ? `/${mapped}` : mapped;
}

export function resolveAssetUrl(src) {
  const normalized = normalizeAssetPath(src);
  if (!normalized) return "";
  if (
    normalized.startsWith("http://") ||
    normalized.startsWith("https://") ||
    normalized.startsWith("data:") ||
    normalized.startsWith("/")
  ) {
    return normalized;
  }
  return `/${normalized}`;
}
