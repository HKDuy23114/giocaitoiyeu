const LEGACY_BOSS_FILES = new Set(["DS.webp", "Nikador.webp", "Pompom.webp"]);
const LEGACY_LIGHTCONE_FILES = new Set([
  "DDD.png",
  "DDD.webp",
  "GilxSaber.png",
  "GilxSaber.webp",
  "RinxArcher.png",
  "RinxArcher.webp",
]);
const LEGACY_UI_FILES = new Set([
  "BackgroundGioCai.jpg",
  "BackgroundGioCai.webp",
  "LogoGC.png",
  "LogoGC.webp",
  "Graphia.png",
  "Graphia.webp",
  "Graphia2.png",
  "Graphia2.webp",
  "HGTL.png",
  "HGTL.webp",
  "HGTL2.png",
  "HGTL2.webp",
  "SparxieCon.png",
  "SparxieCon.webp",
  "SparxieCon2.png",
  "SparxieCon2.webp",
]);

function toWebpImageExt(pathStr) {
  return pathStr.replace(/\.(png|jpe?g)$/i, ".webp");
}

/**
 * Normalizes legacy flat asset paths (from Google Sheets or existing Firebase rooms)
 * to the restructured public/images/* and public/videos/* layout, and maps
 * legacy .png/.jpg image paths to .webp.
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
    mapped = toWebpImageExt(`images/icons/${clean.slice("Icon/".length)}`);
  } else if (clean.startsWith("HSR_Videos/")) {
    const file = clean.slice("HSR_Videos/".length);
    mapped = `videos/characters/${file.replace(/\.mp4$/i, ".webm")}`;
  } else if (clean.startsWith("images/nanoka_bg/")) {
    mapped = toWebpImageExt(`images/characters/bg/${clean.slice("images/nanoka_bg/".length)}`);
  } else if (clean.startsWith("images/") && !clean.slice("images/".length).includes("/")) {
    const file = clean.slice("images/".length);
    if (LEGACY_BOSS_FILES.has(file)) {
      mapped = `images/bosses/${file}`;
    } else if (LEGACY_UI_FILES.has(file)) {
      mapped = toWebpImageExt(`images/ui/${file}`);
    } else if (LEGACY_LIGHTCONE_FILES.has(file) || /LC\.(png|webp)$/i.test(file)) {
      mapped = toWebpImageExt(`images/lightcones/${file}`);
    } else if (/Full\.(png|webp)$/i.test(file)) {
      mapped = toWebpImageExt(`images/characters/full/${file}`);
    } else if (/\.(png|jpe?g|webp)$/i.test(file)) {
      mapped = toWebpImageExt(`images/characters/icons/${file}`);
    }
  } else if (clean.startsWith("images/")) {
    mapped = toWebpImageExt(clean);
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
