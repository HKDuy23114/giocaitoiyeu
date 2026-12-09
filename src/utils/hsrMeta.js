export const ELEMENT_OPTIONS = [
  { id: "all", label: "Mọi Nguyên tố", enLabel: "All Elements", icon: "" },
  { id: "Physical", label: "Vật Lý", enLabel: "Physical", icon: "/images/icons/Type_Physical_Small.webp" },
  { id: "Fire", label: "Hỏa", enLabel: "Fire", icon: "/images/icons/Type_Fire_Small.webp" },
  { id: "Ice", label: "Băng", enLabel: "Ice", icon: "/images/icons/Type_Ice_Small.webp" },
  { id: "Lightning", label: "Lôi", enLabel: "Lightning", icon: "/images/icons/Type_Lightning_Small.webp" },
  { id: "Wind", label: "Phong", enLabel: "Wind", icon: "/images/icons/Type_Wind_Small.webp" },
  { id: "Quantum", label: "Lượng Tử", enLabel: "Quantum", icon: "/images/icons/Type_Quantum_Small.webp" },
  { id: "Imaginary", label: "Số Ảo", enLabel: "Imaginary", icon: "/images/icons/Type_Imaginary_Small.webp" },
];

export const PATH_OPTIONS = [
  { id: "all", label: "Mọi Vận mệnh", enLabel: "All Paths", icon: "" },
  { id: "Destruction", label: "Hủy Diệt", enLabel: "Destruction", icon: "/images/icons/Icon_Path_Destruction_Medium.webp" },
  { id: "Hunt", label: "Săn Bắn", enLabel: "The Hunt", icon: "/images/icons/Icon_Path_The_Hunt_Medium.webp" },
  { id: "Erudition", label: "Tri Thức", enLabel: "Erudition", icon: "/images/icons/Icon_Path_Erudition_Medium.webp" },
  { id: "Harmony", label: "Hòa Hợp", enLabel: "Harmony", icon: "/images/icons/Icon_Path_Harmony_Medium.webp" },
  { id: "Nihility", label: "Hư Vô", enLabel: "Nihility", icon: "/images/icons/Icon_Path_Nihility_Medium.webp" },
  { id: "Preservation", label: "Bảo Hộ", enLabel: "Preservation", icon: "/images/icons/Icon_Path_Preservation_Medium.webp" },
  { id: "Abundance", label: "Trù Phú", enLabel: "Abundance", icon: "/images/icons/Icon_Path_Abundance_Medium.webp" },
  { id: "Remembrance", label: "Ký Ức", enLabel: "Remembrance", icon: "/images/icons/Icon_Path_Remembrance_Medium.webp" },
  { id: "Elation", label: "Vui Vẻ", enLabel: "Elation", icon: "/images/icons/Icon_Path_Elation_Medium.webp" },
];

const ELEMENT_ALIASES = {
  physical: "Physical",
  "vật lý": "Physical",
  "vat ly": "Physical",
  fire: "Fire",
  "hỏa": "Fire",
  hoa: "Fire",
  ice: "Ice",
  "băng": "Ice",
  bang: "Ice",
  lightning: "Lightning",
  "lôi": "Lightning",
  loi: "Lightning",
  wind: "Wind",
  phong: "Wind",
  quantum: "Quantum",
  "lượng tử": "Quantum",
  "luong tu": "Quantum",
  imaginary: "Imaginary",
  "số ảo": "Imaginary",
  "so ao": "Imaginary",
};

const PATH_ALIASES = {
  destruction: "Destruction",
  "hủy diệt": "Destruction",
  "huy diet": "Destruction",
  hunt: "Hunt",
  "the hunt": "Hunt",
  "săn bắn": "Hunt",
  "san ban": "Hunt",
  erudition: "Erudition",
  "tri thức": "Erudition",
  "tri thuc": "Erudition",
  harmony: "Harmony",
  "hòa hợp": "Harmony",
  "hoa hop": "Harmony",
  nihility: "Nihility",
  "hư vô": "Nihility",
  "hu vo": "Nihility",
  preservation: "Preservation",
  "bảo hộ": "Preservation",
  "bao ho": "Preservation",
  abundance: "Abundance",
  "trù phú": "Abundance",
  "tru phu": "Abundance",
  remembrance: "Remembrance",
  "ký ức": "Remembrance",
  "ky uc": "Remembrance",
  elation: "Elation",
  "vui vẻ": "Elation",
  "vui ve": "Elation",
  "hoan lạc": "Elation",
  "hoan lac": "Elation",
};

const ELEMENT_LABEL_MAP = Object.fromEntries(
  ELEMENT_OPTIONS.filter((o) => o.id !== "all").map((o) => [o.id, o.label])
);

const ELEMENT_EN_LABEL_MAP = Object.fromEntries(
  ELEMENT_OPTIONS.filter((o) => o.id !== "all").map((o) => [o.id, o.enLabel])
);

const PATH_LABEL_MAP = Object.fromEntries(
  PATH_OPTIONS.filter((o) => o.id !== "all").map((o) => [o.id, o.label])
);

const PATH_EN_LABEL_MAP = Object.fromEntries(
  PATH_OPTIONS.filter((o) => o.id !== "all").map((o) => [o.id, o.enLabel])
);

const ELEMENT_ICON_MAP = Object.fromEntries(
  ELEMENT_OPTIONS.filter((o) => o.id !== "all").map((o) => [o.id, o.icon])
);

const PATH_ICON_MAP = Object.fromEntries(
  PATH_OPTIONS.filter((o) => o.id !== "all").map((o) => [o.id, o.icon])
);

export function normalizeElement(raw) {
  if (!raw || typeof raw !== "string") return "";
  const key = raw.trim().toLowerCase();
  return ELEMENT_ALIASES[key] || raw.trim();
}

export function normalizePath(raw) {
  if (!raw || typeof raw !== "string") return "";
  const key = raw.trim().toLowerCase();
  return PATH_ALIASES[key] || raw.trim();
}

export function getCharElement(char) {
  if (!char) return "";
  const raw =
    char.element ??
    char.Element ??
    char["Nguyên tố"] ??
    char["nguyen to"] ??
    "";
  return normalizeElement(String(raw));
}

export function getCharPath(char) {
  if (!char) return "";
  const raw =
    char.path ??
    char.Path ??
    char["Vận mệnh"] ??
    char["van menh"] ??
    "";
  return normalizePath(String(raw));
}

export function getElementLabel(char, lang = "vi") {
  const id = typeof char === "string" ? normalizeElement(char) : getCharElement(char);
  if (lang === "en") return ELEMENT_EN_LABEL_MAP[id] || id;
  return ELEMENT_LABEL_MAP[id] || id;
}

export function getPathLabel(char, lang = "vi") {
  const id = typeof char === "string" ? normalizePath(char) : getCharPath(char);
  if (lang === "en") return PATH_EN_LABEL_MAP[id] || id;
  return PATH_LABEL_MAP[id] || id;
}

export function getElementIcon(char) {
  const id = typeof char === "string" ? normalizeElement(char) : getCharElement(char);
  return ELEMENT_ICON_MAP[id] || "";
}

export function getPathIcon(char) {
  const id = typeof char === "string" ? normalizePath(char) : getCharPath(char);
  return PATH_ICON_MAP[id] || "";
}

export function matchesElementAndPath(char, elementFilter, pathFilter) {
  if (elementFilter && elementFilter !== "all") {
    if (getCharElement(char) !== elementFilter) return false;
  }
  if (pathFilter && pathFilter !== "all") {
    if (getCharPath(char) !== pathFilter) return false;
  }
  return true;
}

function normalizeSigOwner(name) {
  const clean = (name || "")
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[\s.&]+/g, "");
  if (clean === "geopard") return "gepard";
  return clean;
}

export function isSignatureLightCone(lc, ownerName) {
  const normOwner = normalizeSigOwner(ownerName);
  if (!normOwner) return false;
  const normLcOwner = normalizeSigOwner(lc?.characterName);
  return Boolean(normLcOwner && normLcOwner === normOwner);
}

export function filterAndSortLightCones(lightcones, query, ownerName, ownerPath) {
  const q = (query || "").trim().toLowerCase();
  const normPath = normalizePath(ownerPath || "");

  return (lightcones || [])
    .filter((lc) => {
      if (normPath) {
        const lcPath = getCharPath(lc);
        if (lcPath && lcPath !== normPath) return false;
      }
      if (!q) return true;
      const lcName = (lc.lightConeName || "").toLowerCase();
      const charName = (lc.characterName || "").toLowerCase();
      return lcName.includes(q) || charName.includes(q);
    })
    .toSorted((a, b) => {
      const aSig = isSignatureLightCone(a, ownerName);
      const bSig = isSignatureLightCone(b, ownerName);
      if (aSig && !bSig) return -1;
      if (!aSig && bSig) return 1;
      return (a.lightConeName || "").localeCompare(b.lightConeName || "");
    });
}
