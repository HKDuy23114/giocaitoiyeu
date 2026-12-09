/**
 * Per-character portrait framing overrides for LineupStage (images/characters/bg).
 * - x: horizontal shift (% of card width; negative = left, positive = right)
 * - y: vertical shift (% of card height; negative = up, positive = down)
 * - scale: zoom multiplier (default is 1.76 in CSS)
 *
 * Keys are matched case-insensitively against characterName or image file stem
 * (e.g. "Anaxa", "Sobin", "DanHengIL").
 */
export const LINEUP_PORTRAIT_ADJUSTMENTS = {
  Acheron: { scale: 1.94 },
  Aglaea: { x: "-10%", y: "15%", scale: 1.94 },
  Aha: { x: "15%", y: "-15%", scale: 1.94 },
  Anaxa: { x: "-20%", y: "-10%" },
  Archer: { x: "-10%", y: "-15%", scale: 1.94 },
  Argenti: { x: "35%", y: "-10%" },
  Arlan: { x: "-20%", y: "-5%" },
  Ashveil: { y: "-10%", scale: 1.94 },
  Asta: { y: "-5%" },
  AstraYao: { x: "-5%", y: "20%" },
  Aventurine: { x: "-10%", y: "-10%", scale: 1.94 },
  Blade: { y: "20%" },
  Boothill: { y: "-10%" },
  Bronya: { x: "10%", y: "-40%", scale: 2.13 },
  Castorice: { x: "15%", y: "-10%" },
  Cipher: { x: "-5%" },
  Cyrene: { y: "-40%", scale: 2.13 },
  DanHeng: { y: "-10%" },
  DanHengIL: { x: "-5%" },
  DanHengPT: { y: "-15%" },
  DMC: { y: "-10%" },
  Ellen: { y: "-20%" },
  EMC: { x: "-5%", y: "-5%" },
  Evanescia: { y: "-5%", scale: 1.94 },
  Evernight: { y: "-10%", scale: 1.94 },
  Feixiao: { x: "-7%", y: "-20%", scale: 1.94 },
  Firefly: { x: "7%", y: "-25%", scale: 1.94 },
  Fugue: { x: "10%", y: "-20%" },
  "FuXuan": { x: "10%" },
  Gallagher: { x: "-20%", y: "5%", scale: 1.41 },
  Gepard: { x: "-10%", y: "-20%" },
  Gilgamesh: { x: "-5%", y: "-5%", scale: 1.94 },
  Guinaifen: { y: "-10%" },
  Herta: { x: "5%", y: "10%" },
  Himeko: { y: "-30%" },
  "Himeko Nova": { x: "15%", y: "-10%", scale: 2.46 },
  HMC: { x: "-5%", y: "-15%", scale: 2.02 },
  Hook: { y: "-20%", scale: 1.94 },
  Huohuo: { y: "-5%" },
  Hyacine: { x: "-20%", y: "-10%" },
  Hysilens: { x: "15%" },
  "Jing Yuan": { x: "-5%", y: "-10%", scale: 1.94 },
  Jingliu: { y: "10%" },
  Kafka: { scale: 2.11 },
  Lingsha: { y: "-15%", scale: 2.11 },
  Luka: { x: "10%" },
  Luocha: { scale: 1.94 },
  Lynx: { x: "-15%", y: "-5%" },
  "March 7th (bh)": { y: "-10%" },
  "March 7th (sb)": { x: "10%" },
  Misha: { x: "-5%", y: "-20%", scale: 1.94 },
  "Mortenax Blade": { y: "-15%", scale: 2.11 },
  Moze: { y: "-15%" },
  Mydei: { x: "10%", y: "-15%" },
  Natasha: { y: "10%" },
  Pearl: { y: "-25%", scale: 2.11 },
  Pela: { x: "20%", y: "-10%" },
  Phainon: { x: "10%", y: "-10%", scale: 1.94 },
  PMC: { y: "-25%", scale: 2.46 },
  Qingque: { y: "-10%" },
  Rappa: { y: "-35%" },
  "Rin Tohsaka": { y: "-20%", scale: 2.11 },
  RMC: { x: "5%", scale: 1.94 },
  Robin: { scale: 1.94 },
  "Robin Summeretto": { x: "5%", scale: 1.94 },
  "Ruan Mei": { x: "-5%", y: "-20%", scale: 1.94 },
  Saber: { x: "10%", scale: 1.94 },
  Seele: { x: "20%", y: "-40%", scale: 2.11 },
  Serval: { x: "-5%", y: "-20%", scale: 2.11 },
  "Silver Wolf": { y: "-10%" },
  "Silver Wolf 999": { y: "-15%", scale: 2.11 },
  Sparkle: { x: "-5%", y: "-5%" },
  Sparxie: { y: "-10%" },
  Sunday: { scale: 1.94 },
  Sushang: { y: "-10%" },
  "The Dahlia": { x: "10%" },
  "The Herta": { y: "-15%" },
  Tingyun: { x: "-5%" },
  "Topaz&Numby": { x: "-5%", y: "15%" },
  Tribbie: { x: "10%", y: "-10%", scale: 1.94 },
  Waven: { y: "-5%" },
  Welt: { x: "10%" },
  YaoGuang: { x: "15%", y: "-20%", scale: 2.02 },
  Yukong: { x: "5%", y: "-10%", scale: 1.94 },
  Yunli: { y: "-25%", scale: 2.11 },
};

const NORMALIZED_ADJUSTMENTS = Object.fromEntries(
  Object.entries(LINEUP_PORTRAIT_ADJUSTMENTS).map(([key, value]) => [
    key.trim().toLowerCase(),
    value,
  ])
);

export function getLineupPortraitStyle(char) {
  const nameKey = String(char?.characterName || "").trim().toLowerCase();
  const rawImg = String(char?.imageFull || char?.imageIcon || "").trim();
  const stemKey = (rawImg.split("/").pop() || "")
    .replace(/(?:Full)?\.(?:png|webp|jpg|jpeg)$/i, "")
    .trim()
    .toLowerCase();

  const adj = NORMALIZED_ADJUSTMENTS[nameKey] || NORMALIZED_ADJUSTMENTS[stemKey];
  if (!adj) return undefined;

  const style = {};
  if (adj.x !== undefined) style["--portrait-x"] = typeof adj.x === "number" ? `${adj.x}%` : adj.x;
  if (adj.y !== undefined) style["--portrait-y"] = typeof adj.y === "number" ? `${adj.y}%` : adj.y;
  if (adj.scale !== undefined) style["--portrait-scale"] = String(adj.scale);
  return Object.keys(style).length > 0 ? style : undefined;
}

export const LINEUP_VIDEO_ADJUSTMENTS = {};

const NORMALIZED_VIDEO_ADJUSTMENTS = Object.fromEntries(
  Object.entries(LINEUP_VIDEO_ADJUSTMENTS).map(([key, value]) => [
    key.trim().toLowerCase(),
    value,
  ])
);

export function getLineupVideoStyle(char) {
  const nameKey = String(char?.characterName || "").trim().toLowerCase();
  const rawImg = String(char?.imageFull || char?.imageIcon || "").trim();
  const stemKey = (rawImg.split("/").pop() || "")
    .replace(/(?:Full)?\.(?:png|webp|jpg|jpeg)$/i, "")
    .trim()
    .toLowerCase();

  const adj = NORMALIZED_VIDEO_ADJUSTMENTS[nameKey] || NORMALIZED_VIDEO_ADJUSTMENTS[stemKey];
  if (!adj) return undefined;

  const style = {};
  if (adj.x !== undefined) style["--video-x"] = typeof adj.x === "number" ? `${adj.x}%` : adj.x;
  if (adj.y !== undefined) style["--video-y"] = typeof adj.y === "number" ? `${adj.y}%` : adj.y;
  if (adj.scale !== undefined) style["--video-scale"] = String(adj.scale);
  return Object.keys(style).length > 0 ? style : undefined;
}
