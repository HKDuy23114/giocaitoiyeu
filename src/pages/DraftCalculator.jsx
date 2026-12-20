import "../styles/calculator.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import HsrFilterIcons from "../components/HsrFilterIcons";
import { useLanguage } from "../context/LanguageContext";
import {
  filterAndSortLightCones,
  getCharPath,
  isSignatureLightCone,
  matchesElementAndPath,
} from "../utils/hsrMeta";
import { loadBalanceSheet } from "../utils/balanceSheet";
import { resolveAssetUrl } from "../utils/assets";

const SAVED_TEAMS_KEY = "hsr_calc_saved_teams_v1";
const NODE_OPTIONS = [1, 2, 3];

function encodeSharePayload(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeSharePayload(raw) {
  try {
    if (!raw || typeof raw !== "string") return null;
    const base64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || !Array.isArray(parsed.s)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function readSavedTeams() {
  try {
    const raw = localStorage.getItem(SAVED_TEAMS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSavedTeams(list) {
  try {
    localStorage.setItem(SAVED_TEAMS_KEY, JSON.stringify(list));
  } catch (err) {
    console.error("Failed to save teams to localStorage:", err);
  }
}

function getSavedEntryTimestamp(entry) {
  if (Number.isFinite(Number(entry?.savedAt))) {
    return Number(entry.savedAt);
  }
  const idPrefix = String(entry?.id || "").split("_")[0];
  const parsed = Number(idPrefix);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getSavedEntryNode(entry) {
  const num = Number(entry?.node);
  return NODE_OPTIONS.includes(num) ? num : 1;
}

function computeSavedEntryCosts(entry, charByName, lcByName) {
  if (!charByName || charByName.size === 0) {
    const fallbackTotal = Number(entry?.totalPoint ?? entry?.rosterCost ?? 0);
    const fallbackRoster = Number(entry?.rosterCost ?? 0);
    return { rosterCost: fallbackRoster, totalPoint: fallbackTotal };
  }

  let rosterCost = 0;
  const slots = Array.isArray(entry?.s) ? entry.s : [];
  slots.forEach((slot) => {
    if (!slot || !slot.c) return;
    const charObj = charByName.get(String(slot.c).trim().toLowerCase());
    const validEidolon = /^E[0-6]$/.test(slot.e) ? slot.e : "E0";
    const charPoint = charObj ? Number(charObj[validEidolon] ?? 0) : 0;

    const lcObj = slot.l
      ? lcByName.get(String(slot.l).trim().toLowerCase())
      : null;
    const validSuper = /^S[1-5]$/.test(slot.s) ? slot.s : "S1";
    const lcPoint = lcObj ? Number(lcObj[validSuper] ?? 0) : 0;

    rosterCost += charPoint + lcPoint;
  });

  const entryCycle = Math.max(0, Number(entry?.c) || 0);
  const totalPoint = rosterCost + entryCycle * 5;
  return {
    rosterCost: Number(rosterCost.toFixed(1)),
    totalPoint: Number(totalPoint.toFixed(2)),
  };
}

function createSavedTeamEntry(payload, rosterCost, totalPoint, savedAtOverride) {
  const now = Number.isFinite(Number(savedAtOverride))
    ? Number(savedAtOverride)
    : Date.now();
  return {
    id: `${now}_${Math.random().toString(36).slice(2, 6)}`,
    savedAt: now,
    ...payload,
    rosterCost: Number(rosterCost.toFixed(1)),
    totalPoint: Number(totalPoint.toFixed(2)),
  };
}

function normalizeImportedSlots(rawSlots) {
  if (!Array.isArray(rawSlots)) return null;
  const slots = [0, 1, 2, 3].map((idx) => {
    const slot = rawSlots[idx];
    if (!slot || typeof slot !== "object" || !slot.c) return null;
    const charName = String(slot.c).trim();
    if (!charName) return null;
    return {
      c: charName,
      e: /^E[0-6]$/.test(slot.e) ? slot.e : "E0",
      l: slot.l ? String(slot.l).trim() : "",
      s: /^S[1-5]$/.test(slot.s) ? slot.s : "S1",
    };
  });
  return slots.some(Boolean) ? slots : null;
}

function getSavedEntryFingerprint(entry) {
  const node = getSavedEntryNode(entry);
  const cycle = Math.max(0, Number(entry?.c) || 0);
  const name = String(entry?.n || "").trim().toLowerCase();
  const slots = Array.isArray(entry?.s) ? entry.s : [];
  const slotKey = [0, 1, 2, 3]
    .map((idx) => {
      const slot = slots[idx];
      if (!slot || !slot.c) return "";
      return [
        String(slot.c).trim().toLowerCase(),
        /^E[0-6]$/.test(slot.e) ? slot.e : "E0",
        String(slot.l || "").trim().toLowerCase(),
        /^S[1-5]$/.test(slot.s) ? slot.s : "S1",
      ].join(":");
    })
    .join("|");
  return `${node}#${cycle}#${name}#${slotKey}`;
}

export default function DraftCalculator() {
  const { t } = useLanguage();
  const [characters, setCharacters] = useState([]);
  const [lightcones, setLightcones] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);

  const [charSearch, setCharSearch] = useState("");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [elementFilter, setElementFilter] = useState("all");
  const [pathFilter, setPathFilter] = useState("all");
  const [sortBy, setSortBy] = useState("name");

  const [lcSearch, setLcSearch] = useState("");
  const [draft, setDraft] = useState([null, null, null, null]);
  const [selectedNode, setSelectedNode] = useState(1);
  const [activeSlot, setActiveSlot] = useState(null);

  const [showLCModal, setShowLCModal] = useState(false);
  const [selectedLC, setSelectedLC] = useState(null);
  const [lcSlot, setLcSlot] = useState(null);

  const [cycle, setCycle] = useState(0);
  const [teamNameInput, setTeamNameInput] = useState("");
  const [savedTeams, setSavedTeams] = useState(() => readSavedTeams());
  const [savedSortBy, setSavedSortBy] = useState("recent");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [shareToast, setShareToast] = useState("");
  const toastTimerRef = useRef(null);
  const [linkToast, setLinkToast] = useState("");
  const linkToastTimerRef = useRef(null);
  const importFileRef = useRef(null);
  const [pendingSharePayload, setPendingSharePayload] = useState(() => {
    const param = new URLSearchParams(window.location.search).get("team");
    return param ? decodeSharePayload(param) : null;
  });

  useEffect(() => {
    document.title = t("calculator.docTitle");
  }, [t]);

  const loadData = useCallback((signal, forceRefresh = false) => {
    return loadBalanceSheet({
      signal,
      forceRefresh,
      coerceNumbers: true,
      onLoadingChange: setIsLoading,
      onRefreshingChange: setIsRefreshing,
      onData: ({ characters: nextChars, lightcones: nextLcs, usingFallback: fb }) => {
        setCharacters(nextChars);
        setLightcones(nextLcs);
        setUsingFallback(fb);
      },
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const hydrateTeamPayload = useCallback(
    (payload) => {
      if (!payload || !Array.isArray(payload.s) || characters.length === 0) return;

      const charMap = new Map(
        characters.map((c) => [(c.characterName || "").trim().toLowerCase(), c])
      );
      const lcMap = new Map(
        lightcones.map((lc) => [(lc.lightConeName || "").trim().toLowerCase(), lc])
      );

      const nextDraft = [0, 1, 2, 3].map((idx) => {
        const slot = payload.s[idx];
        if (!slot || !slot.c) return null;
        const char = charMap.get(String(slot.c).trim().toLowerCase());
        if (!char) return null;

        const validEidolon = /^E[0-6]$/.test(slot.e) ? slot.e : "E0";
        const validSuper = /^S[1-5]$/.test(slot.s) ? slot.s : "S1";
        const lc = slot.l ? lcMap.get(String(slot.l).trim().toLowerCase()) : null;

        return {
          characterName: char.characterName,
          imageFull: char.imageFull,
          rarity: Number(char.rarity) === 5 ? 5 : 4,
          pointE0: Number(char.E0 ?? 0),
          pointE1: Number(char.E1 ?? 0),
          pointE2: Number(char.E2 ?? 0),
          pointE3: Number(char.E3 ?? 0),
          pointE4: Number(char.E4 ?? 0),
          pointE5: Number(char.E5 ?? 0),
          pointE6: Number(char.E6 ?? 0),
          eidolon: validEidolon,
          superimposition: validSuper,
          ...(lc
            ? {
                lightCone: lc,
                lightConeImage: lc.imageUrl,
              }
            : {}),
        };
      });

      setDraft(nextDraft);
      setCycle(Math.max(0, Number(payload.c) || 0));
      const parsedNode = Number(payload.node);
      if (NODE_OPTIONS.includes(parsedNode)) {
        setSelectedNode(parsedNode);
      }
      setActiveSlot(null);
      if (typeof payload.n === "string" && payload.n.trim()) {
        setTeamNameInput(payload.n.trim());
      }
    },
    [characters, lightcones]
  );

  useEffect(() => {
    if (pendingSharePayload && characters.length > 0) {
      hydrateTeamPayload(pendingSharePayload);
      setPendingSharePayload(null);
    }
  }, [pendingSharePayload, characters.length, hydrateTeamPayload]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (showLCModal) setShowLCModal(false);
        else if (activeSlot !== null) setActiveSlot(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showLCModal, activeSlot]);

  const pickedNames = useMemo(
    () => new Set(draft.map((c) => c?.characterName).filter(Boolean)),
    [draft]
  );

  const charByName = useMemo(
    () =>
      new Map(
        characters.map((c) => [(c.characterName || "").trim().toLowerCase(), c])
      ),
    [characters]
  );

  const lcByName = useMemo(
    () =>
      new Map(
        lightcones.map((lc) => [(lc.lightConeName || "").trim().toLowerCase(), lc])
      ),
    [lightcones]
  );

  const pickCharacter = (char) => {
    if (pickedNames.has(char.characterName)) return;

    setDraft((prevDraft) => {
      const targetIndex =
        activeSlot !== null ? activeSlot : prevDraft.findIndex((s) => !s);
      if (targetIndex === -1) return prevDraft;

      const nextDraft = [...prevDraft];
      nextDraft[targetIndex] = {
        characterName: char.characterName,
        imageFull: char.imageFull,
        rarity: Number(char.rarity) === 5 ? 5 : 4,
        pointE0: Number(char.E0 ?? 0),
        pointE1: Number(char.E1 ?? 0),
        pointE2: Number(char.E2 ?? 0),
        pointE3: Number(char.E3 ?? 0),
        pointE4: Number(char.E4 ?? 0),
        pointE5: Number(char.E5 ?? 0),
        pointE6: Number(char.E6 ?? 0),
        eidolon: "E0",
        superimposition: "S1",
      };
      return nextDraft;
    });

    setActiveSlot(null);
    setCharSearch("");
  };

  const removeCharacter = (slotIndex) => {
    setDraft((prev) => {
      const next = [...prev];
      next[slotIndex] = null;
      return next;
    });
    if (activeSlot === slotIndex) setActiveSlot(null);
  };

  const clearAll = () => {
    setDraft([null, null, null, null]);
    setActiveSlot(null);
    setCycle(0);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (linkToastTimerRef.current) clearTimeout(linkToastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((msg) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setShareToast(msg);
    toastTimerRef.current = setTimeout(() => {
      setShareToast("");
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  const showLinkToast = useCallback((msg) => {
    if (linkToastTimerRef.current) clearTimeout(linkToastTimerRef.current);
    setLinkToast(msg);
    linkToastTimerRef.current = setTimeout(() => {
      setLinkToast("");
      linkToastTimerRef.current = null;
    }, 3000);
  }, []);

  const buildCurrentPayload = (customName) => ({
    n: customName,
    node: selectedNode,
    c: Math.max(0, Number(cycle) || 0),
    s: draft.map((slot) =>
      slot
        ? {
            c: slot.characterName,
            e: slot.eidolon || "E0",
            l: slot.lightCone?.lightConeName || "",
            s: slot.superimposition || "S1",
          }
        : null
    ),
  });

  const handleSaveTeam = () => {
    if (filledCount === 0) return;
    const defaultName = t("calculator.defaultSavedName", { num: savedTeams.length + 1 });
    const name = teamNameInput.trim() || defaultName;
    const payload = buildCurrentPayload(name);
    const newEntry = createSavedTeamEntry(payload, rosterCost, totalPoint);
    const next = [newEntry, ...savedTeams];
    setSavedTeams(next);
    writeSavedTeams(next);
    setTeamNameInput("");
    showToast(t("calculator.toastSaved", { name }));
  };

  const handleLoadSavedTeam = (entry) => {
    hydrateTeamPayload(entry);
    showToast(t("calculator.toastLoaded", { name: entry.n || t("calculator.defaultLineupName") }));
  };

  const handleDeleteSavedTeam = (id) => {
    const next = savedTeams.filter((t) => t.id !== id);
    setSavedTeams(next);
    writeSavedTeams(next);
    setConfirmDeleteId(null);
  };

  const handleExportSavedTeams = () => {
    if (savedTeams.length === 0) return;
    const exportPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      teams: savedTeams.map((entry) => ({
        n: entry.n || t("calculator.defaultLineupName"),
        node: getSavedEntryNode(entry),
        c: Math.max(0, Number(entry.c) || 0),
        s: Array.isArray(entry.s) ? entry.s : [],
        savedAt: getSavedEntryTimestamp(entry),
      })),
    };
    const json = JSON.stringify(exportPayload, null, 2);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `hsr-saved-teams-${dateTag}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(t("calculator.toastExportedJson", { count: savedTeams.length }));
  };

  const handleImportFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.teams)
          ? parsed.teams
          : parsed && Array.isArray(parsed?.s)
            ? [parsed]
            : null;

      if (!rawList) {
        showToast(t("calculator.toastImportInvalid"));
        return;
      }

      const seenFingerprints = new Set(
        savedTeams.map((entry) => getSavedEntryFingerprint(entry))
      );
      const importedEntries = [];
      let skippedCount = 0;

      rawList.forEach((raw) => {
        if (!raw || typeof raw !== "object") return;
        const normalizedSlots = normalizeImportedSlots(raw.s);
        if (!normalizedSlots) return;

        const payload = {
          n:
            typeof raw.n === "string" && raw.n.trim()
              ? raw.n.trim()
              : t("calculator.defaultLineupName"),
          node: getSavedEntryNode(raw),
          c: Math.max(0, Number(raw.c) || 0),
          s: normalizedSlots,
        };

        const fp = getSavedEntryFingerprint(payload);
        if (seenFingerprints.has(fp)) {
          skippedCount += 1;
          return;
        }
        seenFingerprints.add(fp);

        const liveCosts = computeSavedEntryCosts(payload, charByName, lcByName);
        importedEntries.push(
          createSavedTeamEntry(
            payload,
            liveCosts.rosterCost,
            liveCosts.totalPoint,
            raw.savedAt
          )
        );
      });

      if (importedEntries.length === 0) {
        showToast(
          skippedCount > 0
            ? t("calculator.toastImportAllDuplicate")
            : t("calculator.toastImportInvalid")
        );
        return;
      }

      const next = [...importedEntries, ...savedTeams];
      setSavedTeams(next);
      writeSavedTeams(next);
      showToast(
        skippedCount > 0
          ? t("calculator.toastImportedJsonWithSkipped", {
              added: importedEntries.length,
              skipped: skippedCount,
            })
          : t("calculator.toastImportedJson", { added: importedEntries.length })
      );
    } catch {
      showToast(t("calculator.toastImportInvalid"));
    }
  };

  const handleCopyShareLink = async (entry = null) => {
    const payload = entry
      ? {
          n: entry.n || t("calculator.sharedLineupName"),
          ...(NODE_OPTIONS.includes(Number(entry.node)) ? { node: Number(entry.node) } : {}),
          c: Number(entry.c) || 0,
          s: entry.s || [],
        }
      : buildCurrentPayload(teamNameInput.trim() || t("calculator.sharedLineupName"));
    if (!entry && filledCount === 0) return;
    const encoded = encodeSharePayload(payload);
    const url = new URL(window.location.href);
    url.searchParams.set("team", encoded);
    const shareUrl = url.toString();
    try {
      await navigator.clipboard.writeText(shareUrl);
      showLinkToast(entry ? t("calculator.toastCopiedItem", { name: payload.n }) : t("calculator.toastCopiedCurrent"));
    } catch {
      window.prompt(t("calculator.copyPrompt"), shareUrl);
    }
  };

  const openLCModal = (slotIndex) => {
    const char = draft[slotIndex];
    if (!char) return;
    setLcSlot(slotIndex);
    setSelectedLC(char.lightCone || { lightConeName: "none", imageUrl: "" });
    setLcSearch("");
    setShowLCModal(true);
  };

  const applyLC = (lcObj) => {
    if (lcSlot === null || !lcObj) return;
    setDraft((prevDraft) => {
      const nextDraft = [...prevDraft];
      if (!nextDraft[lcSlot]) return prevDraft;
      const updated = { ...nextDraft[lcSlot] };
      if (lcObj.lightConeName === "none") {
        updated.lightCone = null;
        updated.lightConeImage = null;
      } else {
        updated.lightCone = lcObj;
        updated.lightConeImage = lcObj.imageUrl;
        updated.superimposition = updated.superimposition || "S1";
      }
      nextDraft[lcSlot] = updated;
      return nextDraft;
    });
    setShowLCModal(false);
    setLcSearch("");
  };

  const changeEidolon = (slotIndex, value) => {
    setDraft((prev) => {
      const next = [...prev];
      if (!next[slotIndex]) return prev;
      next[slotIndex] = { ...next[slotIndex], eidolon: value };
      return next;
    });
  };

  const changeSuperimposition = (slotIndex, value) => {
    setDraft((prev) => {
      const next = [...prev];
      if (!next[slotIndex]) return prev;
      next[slotIndex] = { ...next[slotIndex], superimposition: value };
      return next;
    });
  };

  const rosterCost = useMemo(() => {
    let sum = 0;
    draft.forEach((char) => {
      if (!char) return;
      const charPoint = Number(char[`point${char.eidolon}`] || 0);
      const lcPoint =
        char.lightCone && char.superimposition
          ? Number(char.lightCone[char.superimposition] || 0)
          : 0;
      sum += charPoint + lcPoint;
    });
    return sum;
  }, [draft]);

  const safeCycle = Math.max(0, Number(cycle) || 0);
  const cycleCostEquivalent = safeCycle * 5;
  const totalPoint = rosterCost + cycleCostEquivalent;
  const filledCount = draft.filter(Boolean).length;

  const savedTeamsByNode = useMemo(() => {
    const grouped = { 1: [], 2: [], 3: [] };
    savedTeams.forEach((entry, index) => {
      const nodeNum = getSavedEntryNode(entry);
      const liveCosts = computeSavedEntryCosts(entry, charByName, lcByName);
      grouped[nodeNum].push({ entry, index, liveCosts });
    });

    NODE_OPTIONS.forEach((nodeNum) => {
      grouped[nodeNum].sort((a, b) => {
        if (savedSortBy === "cost-desc" || savedSortBy === "cost-asc") {
          const direction = savedSortBy === "cost-asc" ? 1 : -1;
          const diff =
            (a.liveCosts.totalPoint - b.liveCosts.totalPoint) * direction;
          if (diff !== 0) return diff;
          const rosterDiff =
            (a.liveCosts.rosterCost - b.liveCosts.rosterCost) * direction;
          if (rosterDiff !== 0) return rosterDiff;
        }
        const timeDiff =
          getSavedEntryTimestamp(b.entry) - getSavedEntryTimestamp(a.entry);
        if (timeDiff !== 0) return timeDiff;
        return a.index - b.index;
      });
      grouped[nodeNum] = grouped[nodeNum].map((item) => ({
        ...item.entry,
        liveRosterCost: item.liveCosts.rosterCost,
        liveTotalPoint: item.liveCosts.totalPoint,
      }));
    });

    return grouped;
  }, [savedTeams, savedSortBy, charByName, lcByName]);

  const filteredCharacters = useMemo(() => {
    const q = charSearch.trim().toLowerCase();
    return characters
      .filter((c) => {
        if (q && !(c.characterName || "").toLowerCase().includes(q)) return false;
        const r = Number(c.rarity) === 5 ? 5 : 4;
        if (rarityFilter === "5" && r !== 5) return false;
        if (rarityFilter === "4" && r !== 4) return false;
        if (!matchesElementAndPath(c, elementFilter, pathFilter)) return false;
        return true;
      })
      .toSorted((a, b) => {
        if (sortBy === "cost-asc") return Number(a.E0 ?? 0) - Number(b.E0 ?? 0);
        if (sortBy === "cost-desc") return Number(b.E0 ?? 0) - Number(a.E0 ?? 0);
        return (a.characterName || "").localeCompare(b.characterName || "");
      });
  }, [characters, charSearch, rarityFilter, elementFilter, pathFilter, sortBy]);

  const modalOwnerSlot = lcSlot !== null ? draft[lcSlot] : null;
  const modalOwnerName = modalOwnerSlot?.characterName || "";
  const modalOwnerPath =
    getCharPath(modalOwnerSlot) ||
    getCharPath(charByName.get(modalOwnerName.trim().toLowerCase()));

  const filteredLightcones = useMemo(
    () => filterAndSortLightCones(lightcones, lcSearch, modalOwnerName, modalOwnerPath),
    [lightcones, lcSearch, modalOwnerName, modalOwnerPath]
  );

  return (
    <div className="calc-page">
      {linkToast && (
        <div className="calc-link-toast-floating" role="status" aria-live="polite">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 6L9 17l-5-5" />
          </svg>
          <span>{linkToast}</span>
        </div>
      )}

      <header className="calc-topbar">
        <div className="calc-topbar-left">
          <Link to="/" className="calc-nav-btn">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            {t("common.home")}
          </Link>
          <h1 className="calc-title">{t("calculator.title")}</h1>
        </div>

        <nav className="calc-nav-links" aria-label={t("home.toolsNavAria")}>
          <button
            type="button"
            className="calc-nav-btn"
            disabled={isRefreshing}
            title={t("common.refreshPointsTitle")}
            onClick={() => loadData(undefined, true)}
          >
            {isRefreshing ? t("common.refreshingPoints") : t("common.refreshPoints")}
          </button>
          <Link to="/data" className="calc-nav-btn">
            {t("common.balanceSheetFull")}
          </Link>
        </nav>
      </header>

      {usingFallback && (
        <div className="data-notice-bar" role="status">
          <span>
            {t("common.sheetsFallbackNotice")}
          </span>
          <button type="button" onClick={() => loadData(undefined, true)}>
            {t("common.retryLoad")}
          </button>
        </div>
      )}

      <main className="top-layout">
        {/* LEFT: 4-SLOT LINEUP & SUMMARY */}
        <section className="left-panel" aria-labelledby="team-builder-heading">
          <div className="calc-section-header">
            <h2 id="team-builder-heading">
              {t("calculator.teamHeading", { count: filledCount })}
            </h2>
            <span className="calc-section-hint">
              {activeSlot !== null
                ? t("calculator.replacingHint", { slot: activeSlot + 1 })
                : t("calculator.defaultHint")}
            </span>
          </div>

          <div className="slot-area">
            {draft.map((char, index) => {
              const isSelectedTarget = activeSlot === index;

              if (!char) {
                return (
                  <div key={index} className="slot-column">
                    <button
                      type="button"
                      className={`slot-box ${isSelectedTarget ? "is-target-slot" : ""}`}
                      onClick={() =>
                        setActiveSlot((prev) => (prev === index ? null : index))
                      }
                    >
                      <span className="calc-empty-num">{t("calculator.slotLabel", { slot: index + 1 })}</span>
                      <span className="calc-empty-hint">
                        {isSelectedTarget ? t("calculator.pickRightHint") : t("calculator.emptySlot")}
                      </span>
                    </button>
                  </div>
                );
              }

              const charPoint = Number(char[`point${char.eidolon}`] || 0);
              const lcPoint =
                char.lightCone && char.superimposition
                  ? Number(char.lightCone[char.superimposition] || 0)
                  : 0;
              const rarity = Number(char.rarity) === 5 ? 5 : 4;

              return (
                <div key={index} className="slot-column">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={t("calculator.slotAria", { slot: index + 1, name: char.characterName })}
                    className={`slot-box filled rarity-${rarity} ${
                      isSelectedTarget ? "is-target-slot" : ""
                    }`}
                    onClick={() =>
                      setActiveSlot((prev) => (prev === index ? null : index))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActiveSlot((prev) => (prev === index ? null : index));
                      }
                    }}
                  >
                    <img
                      src={resolveAssetUrl(char.imageFull)}
                      className="slot-image"
                      alt={char.characterName}
                    />

                    <div className="calc-slot-top">
                      <select
                        aria-label={t("calculator.eidolonAria", { name: char.characterName })}
                        value={char.eidolon}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => changeEidolon(index, e.target.value)}
                        className="calc-tier-select"
                      >
                        <option value="E0">E0</option>
                        <option value="E1">E1</option>
                        <option value="E2">E2</option>
                        <option value="E3">E3</option>
                        <option value="E4">E4</option>
                        <option value="E5">E5</option>
                        <option value="E6">E6</option>
                      </select>

                      <span className="calc-cost-badge">{charPoint.toFixed(1)}</span>
                    </div>

                    <div className="calc-slot-bottom">
                      <div className="calc-char-name" title={char.characterName}>
                        {char.characterName}
                      </div>

                      {char.lightConeImage ? (
                        <div className="calc-lc-row">
                          <div className="calc-lc-meta">
                            <span className="calc-cost-badge">+{lcPoint.toFixed(1)}</span>
                            <select
                              aria-label={t("calculator.superimpositionAria", { name: char.characterName })}
                              value={char.superimposition}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                changeSuperimposition(index, e.target.value)
                              }
                              className="calc-tier-select"
                            >
                              <option value="S1">S1</option>
                              <option value="S2">S2</option>
                              <option value="S3">S3</option>
                              <option value="S4">S4</option>
                              <option value="S5">S5</option>
                            </select>
                          </div>

                          <button
                            type="button"
                            className="calc-lc-trigger"
                            title={t("calculator.lcTriggerTitle")}
                            onClick={(e) => {
                              e.stopPropagation();
                              openLCModal(index);
                            }}
                          >
                            <img
                              src={resolveAssetUrl(char.lightConeImage)}
                              alt={char.lightCone?.lightConeName || "Light Cone"}
                            />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="calc-lc-empty-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            openLCModal(index);
                          }}
                        >
                          {t("calculator.addLcBtn")}
                        </button>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeCharacter(index)}
                    className="slot-delete"
                  >
                    {t("calculator.removeCharBtn", { name: char.characterName })}
                  </button>
                </div>
              );
            })}
          </div>

          {shareToast && (
            <div className="calc-toast-inline" role="status" aria-live="polite">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20 6L9 17l-5-5" />
              </svg>
              <span>{shareToast}</span>
            </div>
          )}

          <div className="calc-summary-panel">
            <div className="calc-summary-row">
              <span className="calc-summary-label">
                {t("calculator.rosterCostLabel")}
              </span>
              <span className="calc-summary-num">{rosterCost.toFixed(1)}</span>
            </div>

            <div className="calc-summary-row">
              <label htmlFor="calc-cycle-input" className="calc-summary-label">
                {t("calculator.cycleLabel")}
              </label>
              <input
                id="calc-cycle-input"
                className="calc-cycle-input"
                type="number"
                min="0"
                step="1"
                value={cycle}
                onChange={(e) =>
                  setCycle(e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))
                }
              />
            </div>

            <div className="calc-summary-row">
              <span className="calc-summary-label">Node</span>
              <div
                className="calc-node-switcher"
                role="group"
                aria-label={t("calculator.nodeSwitcherAria")}
              >
                {NODE_OPTIONS.map((nodeNum) => {
                  const isActive = selectedNode === nodeNum;
                  return (
                    <button
                      key={nodeNum}
                      type="button"
                      aria-pressed={isActive}
                      className={`calc-node-btn ${isActive ? "is-active" : ""}`}
                      onClick={() => setSelectedNode(nodeNum)}
                    >
                      <span className="calc-node-indicator" aria-hidden="true" />
                      {t("calculator.nodeLabel", { num: nodeNum })}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="calc-total-footer">
              <div className="calc-total-block">
                <span className="calc-total-caption">
                  {t("calculator.totalConverted", { cost: rosterCost.toFixed(1), cycle: safeCycle })}
                </span>
                <span className="calc-total-val">{totalPoint.toFixed(2)}</span>
              </div>

              <div className="calc-footer-actions">
                <button
                  type="button"
                  className="calc-save-btn"
                  disabled={filledCount === 0}
                  onClick={handleSaveTeam}
                >
                  {t("calculator.saveTeamBtn")}
                </button>

                <button
                  type="button"
                  onClick={clearAll}
                  disabled={filledCount === 0 && safeCycle === 0}
                  className="clear-btn"
                >
                  {t("calculator.clearAllBtn")}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT: CHARACTER POOL */}
        <section className="char-panel" aria-labelledby="calc-pool-heading">
          <div className="calc-section-header">
            <h2 id="calc-pool-heading">{t("calculator.poolHeading", { count: filteredCharacters.length })}</h2>
          </div>

          <div className="calc-filter-bar">
            <input
              type="text"
              aria-label={t("calculator.searchCharAria")}
              placeholder={t("calculator.searchCharPlaceholder")}
              value={charSearch}
              onChange={(e) => setCharSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filteredCharacters.length > 0) {
                  const firstAvailable = filteredCharacters.find(
                    (c) => !pickedNames.has(c.characterName)
                  );
                  if (firstAvailable) pickCharacter(firstAvailable);
                }
              }}
              className="search-input"
            />

            {[
              { id: "all", label: t("common.all") },
              { id: "5", label: "5★" },
              { id: "4", label: "4★" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`calc-chip ${rarityFilter === tab.id ? "active" : ""}`}
                onClick={() => setRarityFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}

            <HsrFilterIcons
              elementFilter={elementFilter}
              onElementChange={setElementFilter}
              pathFilter={pathFilter}
              onPathChange={setPathFilter}
            />

            <select
              aria-label={t("calculator.sortCharAria")}
              className="calc-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="name">{t("calculator.sortNameAZ")}</option>
            </select>
          </div>

          <div className="char-grid">
            {isLoading ? (
              <p style={{ gridColumn: "1 / -1", color: "#94a3b8" }}>
                {t("calculator.loadingChars")}
              </p>
            ) : (
              filteredCharacters.map((c) => {
                const rarity = Number(c.rarity) === 5 ? 5 : 4;
                const isAlreadyInTeam = pickedNames.has(c.characterName);
                const isTeamFull = filledCount >= 4 && activeSlot === null;

                return (
                  <button
                    key={c.characterName}
                    type="button"
                    className={`calc-char-tile rarity-${rarity}`}
                    disabled={isAlreadyInTeam || isTeamFull}
                    title={`${c.characterName} (${rarity}★)`}
                    onClick={() => pickCharacter(c)}
                  >
                    <img
                      src={resolveAssetUrl(c.imageIcon)}
                      alt={c.characterName}
                      loading="lazy"
                    />
                    <span className="calc-tile-name">{c.characterName}</span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* BOTTOM FULL-WIDTH: SAVED TEAMS BY NODE */}
        <section className="calc-saved-panel" aria-labelledby="calc-saved-heading">
          <div className="calc-saved-header">
            <div className="calc-saved-title-group">
              <h3 id="calc-saved-heading">{t("calculator.savedTeamsHeading", { count: savedTeams.length })}</h3>
              {shareToast && <span className="calc-toast-msg">{shareToast}</span>}
            </div>

            <div className="calc-saved-controls">
              <div className="calc-saved-io-group">
                <button
                  type="button"
                  className="calc-saved-io-btn"
                  disabled={savedTeams.length === 0}
                  aria-label={t("calculator.exportJsonAria")}
                  onClick={handleExportSavedTeams}
                >
                  {t("calculator.exportJsonBtn")}
                </button>
                <button
                  type="button"
                  className="calc-saved-io-btn"
                  aria-label={t("calculator.importJsonAria")}
                  onClick={() => importFileRef.current?.click()}
                >
                  {t("calculator.importJsonBtn")}
                </button>
                <input
                  ref={importFileRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: "none" }}
                  onChange={handleImportFileChange}
                />
              </div>

              <div
                className="calc-saved-sort-group"
                role="group"
                aria-label={t("calculator.savedSortAria")}
              >
                <button
                  type="button"
                  aria-pressed={savedSortBy === "recent"}
                  className={`calc-saved-sort-btn ${savedSortBy === "recent" ? "is-active" : ""}`}
                  onClick={() => setSavedSortBy("recent")}
                >
                  {t("calculator.savedSortRecent")}
                </button>
                <button
                  type="button"
                  aria-pressed={savedSortBy === "cost-desc"}
                  className={`calc-saved-sort-btn ${savedSortBy === "cost-desc" ? "is-active" : ""}`}
                  onClick={() => setSavedSortBy("cost-desc")}
                >
                  {t("calculator.savedSortCostDesc")}
                </button>
                <button
                  type="button"
                  aria-pressed={savedSortBy === "cost-asc"}
                  className={`calc-saved-sort-btn ${savedSortBy === "cost-asc" ? "is-active" : ""}`}
                  onClick={() => setSavedSortBy("cost-asc")}
                >
                  {t("calculator.savedSortCostAsc")}
                </button>
              </div>
            </div>
          </div>

          <div className="calc-save-row">
            <input
              type="text"
              className="calc-save-input"
              aria-label={t("calculator.savedNameAria")}
              placeholder={t("calculator.savedNamePlaceholder")}
              value={teamNameInput}
              maxLength={40}
              onChange={(e) => setTeamNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filledCount > 0) handleSaveTeam();
              }}
            />
          </div>

          <div className="calc-saved-nodes-grid">
            {NODE_OPTIONS.map((nodeNum) => {
              const nodeEntries = savedTeamsByNode[nodeNum] || [];
              const isCurrentNode = selectedNode === nodeNum;
              return (
                <div
                  key={nodeNum}
                  className={`calc-saved-node-col ${isCurrentNode ? "is-selected-node" : ""}`}
                >
                  <div className="calc-saved-node-header">
                    <span className="calc-saved-node-name">
                      {t("calculator.nodeLabel", { num: nodeNum })}
                    </span>
                    <span className="calc-saved-node-count">{nodeEntries.length}</span>
                  </div>

                  {nodeEntries.length === 0 ? (
                    <p className="calc-saved-empty">
                      {t("calculator.savedNodeEmpty", { num: nodeNum })}
                    </p>
                  ) : (
                    <div className="calc-saved-node-list">
                      {nodeEntries.map((entry) => {
                        const slots = (entry.s || []).filter(Boolean);
                        const entryCycle = Math.max(0, Number(entry.c) || 0);
                        const isConfirming = confirmDeleteId === entry.id;
                        return (
                          <div key={entry.id} className="calc-saved-item">
                            <div className="calc-saved-item-top">
                              <span
                                className="calc-saved-title"
                                title={entry.n || t("calculator.defaultLineupName")}
                              >
                                {entry.n || t("calculator.defaultLineupName")}
                              </span>
                              <span className="calc-saved-cost-pill">
                                {Number(entry.liveTotalPoint ?? entry.totalPoint ?? 0).toFixed(2)} {t("calculator.pointUnit")} · {entryCycle} Cycle
                              </span>
                            </div>

                            <div className="calc-saved-roster">
                              {slots.map((s, sIdx) => {
                                const charObj = charByName.get(String(s.c || "").trim().toLowerCase());
                                const lcObj = s.l
                                  ? lcByName.get(String(s.l).trim().toLowerCase())
                                  : null;
                                return (
                                  <span
                                    key={`${entry.id}-${s.c}-${sIdx}`}
                                    className="calc-saved-chip"
                                    title={`${s.c} (${s.e || "E0"})${s.l ? ` + ${s.l} (${s.s || "S1"})` : ""}`}
                                  >
                                    {charObj?.imageIcon && (
                                      <img
                                        src={resolveAssetUrl(charObj.imageIcon)}
                                        alt={s.c}
                                        className="calc-saved-char-icon"
                                        loading="lazy"
                                      />
                                    )}
                                    <span>{s.c}</span>
                                    <span className="calc-saved-tier">{s.e || "E0"}</span>
                                    {lcObj?.imageUrl && (
                                      <>
                                        <img
                                          src={resolveAssetUrl(lcObj.imageUrl)}
                                          alt={s.l}
                                          className="calc-saved-lc-icon"
                                          loading="lazy"
                                        />
                                        <span className="calc-saved-lc-tier">{s.s || "S1"}</span>
                                      </>
                                    )}
                                  </span>
                                );
                              })}
                            </div>

                            <div className="calc-saved-actions">
                              {isConfirming ? (
                                <>
                                  <button
                                    type="button"
                                    className="calc-saved-del-confirm"
                                    onClick={() => handleDeleteSavedTeam(entry.id)}
                                  >
                                    {t("common.confirm")}
                                  </button>
                                  <button
                                    type="button"
                                    className="calc-saved-cancel"
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    {t("common.cancel")}
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="calc-saved-load"
                                    onClick={() => handleLoadSavedTeam(entry)}
                                  >
                                    {t("calculator.loadBtn")}
                                  </button>
                                  <button
                                    type="button"
                                    className="calc-saved-link"
                                    aria-label={t("calculator.copyLinkAria", { name: entry.n || t("calculator.defaultLineupName") })}
                                    onClick={() => handleCopyShareLink(entry)}
                                  >
                                    {t("calculator.linkBtn")}
                                  </button>
                                  <button
                                    type="button"
                                    className="calc-saved-del"
                                    aria-label={t("calculator.deleteAria", { name: entry.n || t("calculator.defaultLineupName") })}
                                    onClick={() => setConfirmDeleteId(entry.id)}
                                  >
                                    {t("common.delete")}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* SCOPED LIGHT CONE MODAL */}
      {showLCModal && (
        <div
          className="calc-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="calc-lc-title"
          onClick={() => setShowLCModal(false)}
        >
          <div className="calc-modal-box" onClick={(e) => e.stopPropagation()}>
            <h2 id="calc-lc-title">
              {t("calculator.lcModalTitle", {
                owner: modalOwnerName ? t("calculator.lcModalOwnerPrefix", { name: modalOwnerName }) : "",
              })}
            </h2>

            <input
              type="text"
              aria-label={t("calculator.lcSearchAria")}
              placeholder={t("calculator.lcSearchPlaceholder")}
              value={lcSearch}
              onChange={(e) => setLcSearch(e.target.value)}
              className="search-input"
              autoFocus
            />

            <div className="calc-modal-grid">
              <button
                type="button"
                className={`calc-lc-card blank ${
                  selectedLC?.lightConeName === "none" ? "selected" : ""
                }`}
                onClick={() => setSelectedLC({ lightConeName: "none", imageUrl: "" })}
                onDoubleClick={() => applyLC({ lightConeName: "none", imageUrl: "" })}
              >
                <p>{t("calculator.lcNoneTitle")}</p>
                <span className="calc-lc-owner">{t("calculator.lcNoneCost")}</span>
              </button>

              {filteredLightcones.map((lc) => {
                const isSig = isSignatureLightCone(lc, modalOwnerName);
                const isSelected = selectedLC?.lightConeName === lc.lightConeName;
                const s1 = Number(lc.S1 ?? 0);

                return (
                  <button
                    key={`${lc.lightConeName}-${lc.characterName}`}
                    type="button"
                    className={`calc-lc-card ${isSelected ? "selected" : ""}`}
                    onClick={() => setSelectedLC(lc)}
                    onDoubleClick={() => applyLC(lc)}
                  >
                    {isSig && <span className="calc-lc-sig">{t("common.signature")}</span>}
                    <span className="calc-lc-s1">S1 +{s1.toFixed(1)}</span>
                    <img
                      src={resolveAssetUrl(lc.imageUrl)}
                      alt={lc.lightConeName || lc.characterName}
                      loading="lazy"
                    />
                    <p>{lc.lightConeName || lc.characterName}</p>
                    {lc.characterName && (
                      <span className="calc-lc-owner">{lc.characterName}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="calc-modal-actions">
              <button
                type="button"
                className="calc-btn-cancel"
                onClick={() => setShowLCModal(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="calc-btn-confirm"
                disabled={!selectedLC}
                onClick={() => applyLC(selectedLC)}
              >
                {t("calculator.confirmAttachLc")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
