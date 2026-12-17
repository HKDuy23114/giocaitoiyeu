import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { onValue, ref, set } from "firebase/database";
import { Link, useSearchParams } from "react-router-dom";
import { useDiscordAuth } from "../context/useDiscordAuth";
import { useLanguage } from "../context/LanguageContext";
import { useTheme } from "../context/ThemeContext";
import { db } from "../firebase";
import { isOfficialHostDiscord } from "../utils/discordAuth";
import {
  applyMatchOutcome,
  createDefaultTeams,
  shuffleTeamsList,
  TEAM_COUNT,
} from "../utils/bracketEngine";
import {
  buildPlayoffs8Matches,
  buildSwissRoundMatches,
  computePlayoffs8Layout,
  computeSwissStandings,
  createInitialSwissBracketState,
} from "../utils/swissEngine";
import { exportBracketAsPng } from "../utils/bracketExport";
import { fetchTournamentTeams } from "../utils/teamSheet";
import "../styles/bracket.css";

const LOCAL_STORAGE_KEY = "hsr_bracket_16_v4";
const DEFAULT_CLOUD_BRACKET_ID = "official-16";

function stripUndefined(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item));
  }
  const out = {};
  Object.entries(value).forEach(([k, v]) => {
    if (v !== undefined) {
      out[k] = stripUndefined(v);
    }
  });
  return out;
}

function normalizeBracketFromCloud(data) {
  if (!data || !data.teams) return null;
  const teamsArr = Array.isArray(data.teams)
    ? data.teams
    : Object.values(data.teams || {});
  if (teamsArr.length === 0) return null;

  const normalizeMatchesMap = (mapObj) => {
    if (!mapObj || typeof mapObj !== "object") return {};
    const out = {};
    Object.entries(mapObj).forEach(([k, m]) => {
      if (!m) return;
      out[k] = {
        ...m,
        teamIds: [m.teamIds?.[0] || null, m.teamIds?.[1] || null],
        scores: [Number(m.scores?.[0] ?? 0), Number(m.scores?.[1] ?? 0)],
      };
    });
    return out;
  };

  const rawRounds = Array.isArray(data.swissRounds)
    ? data.swissRounds
    : data.swissRounds && typeof data.swissRounds === "object"
    ? Object.values(data.swissRounds)
    : [];

  const swissRounds = rawRounds
    .filter(Boolean)
    .map((r) => {
      const normalizedMatches = normalizeMatchesMap(r.matches);
      Object.keys(normalizedMatches).forEach((id) => {
        normalizedMatches[id] = { ...normalizedMatches[id], bestOf: 1 };
      });
      return {
        ...r,
        matches: normalizedMatches,
      };
    })
    .sort((a, b) => Number(a.round || 0) - Number(b.round || 0));

  const playoffsMap = normalizeMatchesMap(data.playoffs);
  Object.keys(playoffsMap).forEach((id) => {
    playoffsMap[id] = { ...playoffsMap[id], bestOf: 3 };
  });

  return {
    ...data,
    teams: teamsArr,
    format: data.format === "double" ? "single" : data.format || "swiss",
    swissRounds,
    playoffs: playoffsMap,
    matches: normalizeMatchesMap(data.matches),
    standingOverrides: data.standingOverrides || {},
  };
}

function loadSavedBracket() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return { ...createInitialSwissBracketState(), updatedAt: 0 };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.teams)) {
      return { ...createInitialSwissBracketState(), updatedAt: 0 };
    }
    return parsed;
  } catch {
    return { ...createInitialSwissBracketState(), updatedAt: 0 };
  }
}

function mapSheetTeamsTo16(sheetTeams) {
  return Array.from({ length: TEAM_COUNT }, (_, idx) => {
    const found = sheetTeams[idx];
    return {
      id: `team-${idx + 1}`,
      seed: idx + 1,
      name: found ? found.name : "BYE",
      isBye: !found,
    };
  });
}

function mergeQualifiedIntoCustomPlayoffs(existingPlayoffs, only3Wins) {
  const po = { ...(existingPlayoffs || {}) };
  const validSet = new Set(only3Wins.map((s) => s.teamId));
  const alreadyPlaced = new Set();

  // Keep existing valid 3-win placements in QF, clear teams that no longer have 3 wins
  for (let i = 0; i < 4; i += 1) {
    const m = po[`po-qf-${i}`];
    if (!m) continue;
    const nextIds = m.teamIds.map((id) => {
      if (id && validSet.has(id)) {
        alreadyPlaced.add(id);
        return id;
      }
      return null;
    });
    po[`po-qf-${i}`] = { ...m, teamIds: nextIds };
  }

  // Place newly qualified 3-win teams into any remaining empty slots
  const toInsert = only3Wins
    .map((s) => s.teamId)
    .filter((id) => !alreadyPlaced.has(id));
  let ptr = 0;
  for (let i = 0; i < 4 && ptr < toInsert.length; i += 1) {
    const m = po[`po-qf-${i}`];
    if (!m) continue;
    const nextIds = [...m.teamIds];
    for (let s = 0; s < 2 && ptr < toInsert.length; s += 1) {
      if (!nextIds[s]) {
        nextIds[s] = toInsert[ptr++];
      }
    }
    po[`po-qf-${i}`] = { ...m, teamIds: nextIds };
  }
  return po;
}

function TrophyIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  );
}

function DragHandleIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle cx="9" cy="6" r="1.8" />
      <circle cx="15" cy="6" r="1.8" />
      <circle cx="9" cy="12" r="1.8" />
      <circle cx="15" cy="12" r="1.8" />
      <circle cx="9" cy="18" r="1.8" />
      <circle cx="15" cy="18" r="1.8" />
    </svg>
  );
}

export default function BracketPage() {
  const { t } = useLanguage();
  const { theme } = useTheme();
  const { user: discordUser } = useDiscordAuth();
  const [searchParams] = useSearchParams();
  const activeBracketId = searchParams.get("id") || DEFAULT_CLOUD_BRACKET_ID;

  const [officialHostsMap, setOfficialHostsMap] = useState(null);
  const [bracket, setBracket] = useState(loadSavedBracket);
  const bracketRef = useRef(bracket);
  bracketRef.current = bracket;
  const lastLocalWriteRef = useRef(0);
  const initializedFromCloudRef = useRef(false);
  const [swissSubView, setSwissSubView] = useState("board"); // "board" | "standings"
  const [editModePref, setEditModePref] = useState(true);
  const [hoveredTeamId, setHoveredTeamId] = useState(null);
  const [pinnedTeamId, setPinnedTeamId] = useState(null);
  const [selectedMatchRef, setSelectedMatchRef] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [cloudStatus, setCloudStatus] = useState("");
  const [copiedShare, setCopiedShare] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef(null);
  const [loadingInitialTeams, setLoadingInitialTeams] = useState(false);
  const [dragItem, setDragItem] = useState(null); // { roundNumber, poolKey, teamId }
  const [dragR1Slot, setDragR1Slot] = useState(null); // { matchId, slot, teamId }
  const [dragPlayoffSlot, setDragPlayoffSlot] = useState(null); // { matchId, slot }

  // Viewport Pan & Zoom
  const viewportRef = useRef(null);
  const swissBoardRef = useRef(null);
  const [swissConnectors, setSwissConnectors] = useState({ width: 0, height: 0, paths: [] });
  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 680 });
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState({ x: 16, y: 12 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const fileInputRef = useRef(null);

  useEffect(() => {
    document.title = t("bracket.docTitle");
  }, [t]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMoreMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreMenuOpen]);

  useEffect(() => {
    const hostsRef = ref(db, "config/officialHosts");
    const unsub = onValue(hostsRef, (snap) => {
      const val = snap.val();
      setOfficialHostsMap(val && typeof val === "object" ? val : null);
    });
    return () => unsub();
  }, []);

  const canEdit = isOfficialHostDiscord(discordUser, officialHostsMap);
  const editMode = canEdit && editModePref;

  // Persist locally
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(bracket));
    } catch {
      // Ignore storage quota errors
    }
  }, [bracket]);

  // Subscribe to Firebase (rooms/bracket_official-16 or ?id=...) so everyone sees live updates without resetting
  useEffect(() => {
    let cancelled = false;
    const dbRef = ref(db, `rooms/bracket_${activeBracketId}`);
    const unsub = onValue(dbRef, (snap) => {
      if (cancelled) return;
      const raw = snap.val();
      const normalized = normalizeBracketFromCloud(raw);
      const localTs = Math.max(
        lastLocalWriteRef.current,
        Number(bracketRef.current?.updatedAt || 0)
      );

      if (normalized) {
        initializedFromCloudRef.current = true;
        const cloudTs = Number(normalized.updatedAt || 0);
        if (cloudTs > localTs || localTs === 0) {
          bracketRef.current = normalized;
          setBracket(normalized);
          try {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized));
          } catch {
            // Ignore storage errors
          }
        }
        setCloudStatus("synced");
        return;
      }

      // Firebase node does not exist yet: only initialize from Google Sheet once if no local save
      if (initializedFromCloudRef.current) return;
      initializedFromCloudRef.current = true;
      if (localTs > 0) return;

      setLoadingInitialTeams(true);
      fetchTournamentTeams()
        .then((sheetTeams) => {
          if (cancelled || !Array.isArray(sheetTeams) || sheetTeams.length === 0) return;
          const teams16 = mapSheetTeamsTo16(sheetTeams);
          const fresh = {
            ...createInitialSwissBracketState({
              id: activeBracketId,
              teams: teams16,
            }),
            createdAt: Date.now(),
            updatedAt: 1,
          };
          bracketRef.current = fresh;
          setBracket(fresh);
        })
        .finally(() => {
          if (!cancelled) setLoadingInitialTeams(false);
        });
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [activeBracketId]);

  // Track viewport size
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const updateSize = () => {
      setViewportSize({
        width: el.clientWidth || 1200,
        height: el.clientHeight || 680,
      });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [bracket.format, swissSubView]);

  const isSwissMode = bracket.format === "swiss";

  // Measure Swiss match rows & standing slots to draw orthogonal connector lines between rounds
  useLayoutEffect(() => {
    if (!isSwissMode || swissSubView !== "board") return;
    const boardEl = swissBoardRef.current;
    if (!boardEl) return;

    const boardRect = boardEl.getBoundingClientRect();
    const scale = zoom || 1;
    const width = boardEl.scrollWidth;
    const height = boardEl.scrollHeight;

    const matchAnchors = new Map(); // `${round}-${teamId}` -> { left, right, midY, decided }
    boardEl.querySelectorAll("[data-swiss-match-team]").forEach((el) => {
      const round = el.getAttribute("data-round");
      const teamId = el.getAttribute("data-team-id");
      const decided = el.getAttribute("data-decided") === "true";
      if (!round || !teamId) return;
      const r = el.getBoundingClientRect();
      matchAnchors.set(`${round}-${teamId}`, {
        round: Number(round),
        teamId,
        decided,
        left: (r.left - boardRect.left) / scale,
        right: (r.right - boardRect.left) / scale,
        midY: (r.top + r.height / 2 - boardRect.top) / scale,
      });
    });

    const standingAnchors = new Map(); // `${round}-${teamId}` -> { left, right, midY }
    boardEl.querySelectorAll("[data-swiss-standing]").forEach((el) => {
      const round = el.getAttribute("data-round");
      const teamId = el.getAttribute("data-team-id");
      if (!round || !teamId) return;
      const r = el.getBoundingClientRect();
      standingAnchors.set(`${round}-${teamId}`, {
        round: Number(round),
        teamId,
        left: (r.left - boardRect.left) / scale,
        right: (r.right - boardRect.left) / scale,
        midY: (r.top + r.height / 2 - boardRect.top) / scale,
      });
    });

    const paths = [];
    // 1. Connect Match Row (Round r) -> Standing Slot (Round r)
    matchAnchors.forEach((mPos, key) => {
      const sPos = standingAnchors.get(key);
      if (!sPos) return;
      const midX = mPos.right + (sPos.left - mPos.right) * 0.5;
      paths.push({
        id: `m2s-${key}`,
        teamId: mPos.teamId,
        decided: mPos.decided,
        d: `M ${mPos.right} ${mPos.midY} H ${midX} V ${sPos.midY} H ${sPos.left}`,
      });
    });

    // 2. Connect Standing Slot (Round r) -> Match Row (Round r + 1)
    standingAnchors.forEach((sPos) => {
      const nextKey = `${sPos.round + 1}-${sPos.teamId}`;
      const nextMPos = matchAnchors.get(nextKey);
      if (!nextMPos) return;
      const midX = sPos.right + (nextMPos.left - sPos.right) * 0.5;
      paths.push({
        id: `s2m-${sPos.round}-${sPos.teamId}`,
        teamId: sPos.teamId,
        decided: true,
        d: `M ${sPos.right} ${sPos.midY} H ${midX} V ${nextMPos.midY} H ${nextMPos.left}`,
      });
    });

    setSwissConnectors({ width, height, paths });
  }, [bracket.swissRounds, bracket.standingOverrides, bracket.showKnockout, isSwissMode, swissSubView, zoom]);

  const swissStandings = useMemo(
    () => computeSwissStandings(bracket.teams, bracket.swissRounds || []),
    [bracket.swissRounds, bracket.teams]
  );

  const qualifiedTeams = useMemo(
    () => swissStandings.filter((s) => s.status === "qualified"),
    [swissStandings]
  );

  const activeTreeMatches = useMemo(
    () => bracket.playoffs || {},
    [bracket.playoffs]
  );

  const layout = useMemo(
    () => computePlayoffs8Layout(bracket.playoffs || {}, bracket.includeThirdPlace),
    [bracket.includeThirdPlace, bracket.playoffs]
  );

  const placements = useMemo(() => {
    const po = bracket.playoffs || {};
    const teamLookup = new Map(bracket.teams.map((tm) => [tm.id, tm]));
    return {
      champion: po["po-final-0"]?.winnerId
        ? teamLookup.get(po["po-final-0"].winnerId) || null
        : null,
      runnerUp: po["po-final-0"]?.loserId
        ? teamLookup.get(po["po-final-0"].loserId) || null
        : null,
      third: po["po-third-0"]?.winnerId
        ? teamLookup.get(po["po-third-0"].winnerId) || null
        : null,
    };
  }, [bracket.playoffs, bracket.teams]);

  const teamMap = useMemo(
    () => new Map(bracket.teams.map((tm) => [tm.id, tm])),
    [bracket.teams]
  );

  const activeHighlightTeamId = pinnedTeamId || hoveredTeamId;

  const roundLabelResolver = useCallback(
    (lbl) => {
      if (lbl.section === "po") {
        const poKeys = ["bracket.roundQF", "bracket.roundSF", "bracket.roundFinal"];
        return t(poKeys[lbl.roundIndex] || "bracket.roundQF");
      }
      if (lbl.section === "gf") {
        return lbl.roundIndex === 1 ? t("bracket.roundGFReset") : t("bracket.roundGF");
      }
      if (lbl.section === "lb") {
        const lbKeys = [
          "bracket.roundLbR1",
          "bracket.roundLbR2",
          "bracket.roundLbR3",
          "bracket.roundLbR4",
          "bracket.roundLbSF",
          "bracket.roundLbFinal",
        ];
        return t(lbKeys[lbl.roundIndex] || "bracket.roundLbR1");
      }
      if (bracket.format === "double") {
        const ubKeys = [
          "bracket.roundUbR1",
          "bracket.roundUbQF",
          "bracket.roundUbSF",
          "bracket.roundUbFinal",
        ];
        return t(ubKeys[lbl.roundIndex] || "bracket.roundUbR1");
      }
      const seKeys = [
        "bracket.roundR16",
        "bracket.roundQF",
        "bracket.roundSF",
        "bracket.roundFinal",
      ];
      return t(seKeys[lbl.roundIndex] || "bracket.roundR16");
    },
    [bracket.format, t]
  );

  const fitToScreen = useCallback(() => {
    if (isSwissMode && !bracket.showKnockout) {
      setZoom(0.92);
      setPan({ x: 16, y: 12 });
      return;
    }
    const pad = 32;
    const scaleX = (viewportSize.width - pad) / layout.width;
    const scaleY = (viewportSize.height - pad) / layout.height;
    const nextZoom = Math.max(0.32, Math.min(1.15, Math.min(scaleX, scaleY)));
    const offsetX = Math.max(12, (viewportSize.width - layout.width * nextZoom) / 2);
    const offsetY = Math.max(12, (viewportSize.height - layout.height * nextZoom) / 2);
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: offsetX, y: offsetY });
  }, [bracket.showKnockout, isSwissMode, layout.height, layout.width, viewportSize.height, viewportSize.width]);

  const pushToCloud = useCallback(
    async (nextState) => {
      setCloudStatus("saving");
      try {
        const clean = stripUndefined({
          ...nextState,
          id: activeBracketId,
          isBracketOnly: true,
          updatedAt: nextState.updatedAt || Date.now(),
        });
        await set(ref(db, `rooms/bracket_${activeBracketId}`), clean);
        setCloudStatus("synced");
        return activeBracketId;
      } catch {
        setCloudStatus("error");
        return null;
      }
    },
    [activeBracketId]
  );

  const updateBracket = useCallback(
    (updater) => {
      const prev = bracketRef.current;
      const next = typeof updater === "function" ? updater(prev) : updater;
      const now = Date.now();
      const stamped = {
        ...next,
        id: activeBracketId,
        isBracketOnly: true,
        createdAt: next.createdAt || prev.createdAt || now,
        updatedAt: now,
      };
      lastLocalWriteRef.current = now;
      bracketRef.current = stamped;
      setBracket(stamped);
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(stamped));
      } catch {
        // Ignore storage errors
      }
      if (canEdit) {
        setCloudStatus("saving");
        set(ref(db, `rooms/bracket_${activeBracketId}`), stripUndefined(stamped))
          .then(() => setCloudStatus("synced"))
          .catch(() => setCloudStatus("error"));
      }
    },
    [activeBracketId, canEdit]
  );

  const rebuildBracket = useCallback(
    (nextFormat, nextSeeding, nextTeams, extra = {}) => {
      const includeThirdPlace =
        extra.includeThirdPlace !== undefined
          ? extra.includeThirdPlace
          : bracket.includeThirdPlace;

      if (nextFormat === "swiss") {
        const nextSwiss = createInitialSwissBracketState({
          id: bracket.id,
          title: bracket.title,
          teams: nextTeams,
          seedingMode: nextSeeding,
          includeThirdPlace,
        });
        updateBracket((prev) => ({
          ...prev,
          ...nextSwiss,
          matches: prev.matches || {},
        }));
        return;
      }

      const nextPlayoffs = buildPlayoffs8Matches(qualifiedTeams, includeThirdPlace);
      updateBracket((prev) => ({
        ...prev,
        format: "single",
        includeThirdPlace,
        teams: nextTeams,
        playoffsCustomized: false,
        playoffs: nextPlayoffs,
      }));
    },
    [bracket.id, bracket.includeThirdPlace, bracket.title, qualifiedTeams, updateBracket]
  );

  const handleFormatChange = (nextFormat) => {
    if (nextFormat === bracket.format) return;
    updateBracket((prev) => {
      if (nextFormat === "swiss") {
        const hasExistingSwiss =
          Array.isArray(prev.swissRounds) && prev.swissRounds.length > 0;
        if (hasExistingSwiss) {
          return { ...prev, format: "swiss" };
        }
        const initSwiss = createInitialSwissBracketState({
          id: prev.id,
          title: prev.title,
          teams: prev.teams,
          seedingMode: prev.seedingMode,
          includeThirdPlace: prev.includeThirdPlace,
        });
        return {
          ...prev,
          ...initSwiss,
        };
      }

      // Switching to Single 8 (BO3): preserve all Swiss rounds & ensure playoffs uses only 3-win qualifiers
      const currentStandings = computeSwissStandings(
        prev.teams,
        prev.swissRounds || []
      );
      const only3Wins = currentStandings.filter((s) => s.status === "qualified");
      const poStarted = Object.values(prev.playoffs || {}).some((pm) => pm.winnerId);
      const nextPlayoffs =
        poStarted || prev.playoffsCustomized
          ? mergeQualifiedIntoCustomPlayoffs(prev.playoffs, only3Wins)
          : buildPlayoffs8Matches(only3Wins, prev.includeThirdPlace);

      return {
        ...prev,
        format: "single",
        playoffs: nextPlayoffs,
      };
    });
  };

  const handleResetScores = () => {
    if (!window.confirm(t("bracket.resetScoresConfirm"))) return;
    rebuildBracket(bracket.format, bracket.seedingMode, bracket.teams);
  };

  // Swiss Round Controls (LVUP style: Clear Results, Delete Round, Proceed Round, + Knockout)
  const currentSwissRounds = bracket.swissRounds || [];
  const latestRound = currentSwissRounds[currentSwissRounds.length - 1];
  const latestRoundMatches = latestRound ? Object.values(latestRound.matches || {}) : [];
  const isLatestRoundComplete =
    latestRoundMatches.length > 0 && latestRoundMatches.every((m) => Boolean(m.winnerId));
  const activeTeamsCount = swissStandings.filter((s) => s.status === "active").length;
  const canProceedRound =
    isSwissMode &&
    currentSwissRounds.length < 5 &&
    isLatestRoundComplete &&
    activeTeamsCount >= 2;

  const handleClearLatestRoundResults = () => {
    if (!latestRound) return;
    updateBracket((prev) => {
      const rounds = (prev.swissRounds || []).map((r, idx) => {
        if (idx !== (prev.swissRounds || []).length - 1) return r;
        const clearedMatches = {};
        Object.entries(r.matches || {}).forEach(([id, m]) => {
          clearedMatches[id] = {
            ...m,
            scores: [0, 0],
            winnerId: null,
            loserId: null,
            status: "pending",
          };
        });
        return { ...r, matches: clearedMatches };
      });
      return { ...prev, swissRounds: rounds };
    });
  };

  const handleDeleteLastRound = () => {
    if (currentSwissRounds.length <= 1) return;
    updateBracket((prev) => ({
      ...prev,
      swissRounds: (prev.swissRounds || []).slice(0, -1),
      showKnockout: false,
    }));
  };

  const handleProceedNextRound = () => {
    const nextRoundNum = currentSwissRounds.length + 1;
    if (nextRoundNum > 5) return;
    const prevRoundNum = currentSwissRounds.length;
    const customOrderIds = bracket.standingOverrides?.[prevRoundNum] || null;
    const nextRound = buildSwissRoundMatches({
      teams: bracket.teams,
      swissRounds: currentSwissRounds,
      roundNumber: nextRoundNum,
      customOrderIds,
    });
    updateBracket((prev) => ({
      ...prev,
      swissRounds: [...(prev.swissRounds || []), nextRound],
    }));
  };

  const handleTriggerKnockout = () => {
    // Only teams with 3 wins (qualifiedTeams) are added to Single Elimination BO3
    const poStarted = Object.values(bracket.playoffs || {}).some((pm) => pm.winnerId);
    const nextPlayoffs =
      poStarted || bracket.playoffsCustomized
        ? mergeQualifiedIntoCustomPlayoffs(bracket.playoffs, qualifiedTeams)
        : buildPlayoffs8Matches(qualifiedTeams, bracket.includeThirdPlace);
    updateBracket((prev) => ({
      ...prev,
      showKnockout: true,
      playoffs: nextPlayoffs,
    }));
  };

  // Drag & Drop within a pool in a Round's Standing column
  const handleStandingDrop = (roundNumber, poolKey, targetTeamId, poolEntries) => {
    if (!dragItem || dragItem.roundNumber !== roundNumber || dragItem.poolKey !== poolKey) {
      return;
    }
    if (dragItem.teamId === targetTeamId) return;

    const currentIds = poolEntries.map((e) => e.teamId);
    const fromIdx = currentIds.indexOf(dragItem.teamId);
    const toIdx = currentIds.indexOf(targetTeamId);
    if (fromIdx === -1 || toIdx === -1) return;

    const reorderedPool = [...currentIds];
    const [moved] = reorderedPool.splice(fromIdx, 1);
    reorderedPool.splice(toIdx, 0, moved);

    const fullStanding = computeSwissStandings(
      bracket.teams,
      currentSwissRounds.slice(0, roundNumber)
    );
    const existingOverride = bracket.standingOverrides?.[roundNumber];
    const baseOrder =
      Array.isArray(existingOverride) && existingOverride.length === fullStanding.length
        ? existingOverride
        : fullStanding.map((s) => s.teamId);

    const poolSet = new Set(reorderedPool);
    let ptr = 0;
    const nextFullOrder = baseOrder.map((id) => (poolSet.has(id) ? reorderedPool[ptr++] : id));

    updateBracket((prev) => ({
      ...prev,
      standingOverrides: {
        ...(prev.standingOverrides || {}),
        [roundNumber]: nextFullOrder,
      },
    }));
    setDragItem(null);
  };

  // Drag & Drop to swap teams in Round 1 matches
  const handleR1MatchDrop = (targetMatchId, targetSlot) => {
    if (!dragR1Slot) return;
    if (dragR1Slot.matchId === targetMatchId && dragR1Slot.slot === targetSlot) {
      setDragR1Slot(null);
      return;
    }

    updateBracket((prev) => {
      const rounds = [...(prev.swissRounds || [])];
      const r1 = rounds[0];
      if (!r1 || !r1.matches) return prev;
      const mSource = r1.matches[dragR1Slot.matchId];
      const mTarget = r1.matches[targetMatchId];
      if (!mSource || !mTarget || mSource.winnerId || mTarget.winnerId) return prev;

      const nextMatches = { ...r1.matches };
      const sourceTeamId = mSource.teamIds[dragR1Slot.slot];
      const targetTeamId = mTarget.teamIds[targetSlot];

      if (dragR1Slot.matchId === targetMatchId) {
        const updatedIds = [...mSource.teamIds];
        updatedIds[dragR1Slot.slot] = targetTeamId;
        updatedIds[targetSlot] = sourceTeamId;
        nextMatches[dragR1Slot.matchId] = { ...mSource, teamIds: updatedIds };
      } else {
        const srcIds = [...mSource.teamIds];
        const tgtIds = [...mTarget.teamIds];
        srcIds[dragR1Slot.slot] = targetTeamId;
        tgtIds[targetSlot] = sourceTeamId;
        nextMatches[dragR1Slot.matchId] = { ...mSource, teamIds: srcIds };
        nextMatches[targetMatchId] = { ...mTarget, teamIds: tgtIds };
      }

      rounds[0] = { ...r1, matches: nextMatches };
      return { ...prev, swissRounds: rounds };
    });
    setDragR1Slot(null);
  };

  // Drag & Drop to swap teams in Single 8 BO3 Quarter-finals
  const handlePlayoffSlotDrop = (targetMatchId, targetSlot) => {
    if (!dragPlayoffSlot) return;
    if (dragPlayoffSlot.matchId === targetMatchId && dragPlayoffSlot.slot === targetSlot) {
      setDragPlayoffSlot(null);
      return;
    }
    if (!dragPlayoffSlot.matchId.startsWith("po-qf-") || !targetMatchId.startsWith("po-qf-")) {
      setDragPlayoffSlot(null);
      return;
    }

    updateBracket((prev) => {
      const po = { ...(prev.playoffs || {}) };
      const mSource = po[dragPlayoffSlot.matchId];
      const mTarget = po[targetMatchId];
      if (!mSource || !mTarget || mSource.winnerId || mTarget.winnerId) return prev;

      const sourceTeamId = mSource.teamIds[dragPlayoffSlot.slot] || null;
      const targetTeamId = mTarget.teamIds[targetSlot] || null;

      if (dragPlayoffSlot.matchId === targetMatchId) {
        const updatedIds = [...mSource.teamIds];
        updatedIds[dragPlayoffSlot.slot] = targetTeamId;
        updatedIds[targetSlot] = sourceTeamId;
        po[dragPlayoffSlot.matchId] = { ...mSource, teamIds: updatedIds };
      } else {
        const srcIds = [...mSource.teamIds];
        const tgtIds = [...mTarget.teamIds];
        srcIds[dragPlayoffSlot.slot] = targetTeamId;
        tgtIds[targetSlot] = sourceTeamId;
        po[dragPlayoffSlot.matchId] = { ...mSource, teamIds: srcIds };
        po[targetMatchId] = { ...mTarget, teamIds: tgtIds };
      }

      return {
        ...prev,
        playoffsCustomized: true,
        playoffs: po,
      };
    });
    setDragPlayoffSlot(null);
  };

  const handleShare = async () => {
    const id = canEdit ? await pushToCloud(bracket) : activeBracketId;
    const shareUrl = id
      ? `${window.location.origin}/bracket?id=${encodeURIComponent(id)}`
      : window.location.href;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    } catch {
      window.prompt("Share URL:", shareUrl);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(bracket, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bracket-16-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        if (!parsed || !Array.isArray(parsed.teams)) {
          throw new Error("Invalid");
        }
        updateBracket(parsed);
      } catch {
        window.alert(t("bracket.importError"));
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // Pan & Wheel Zoom handlers
  const handleViewportPointerDown = (e) => {
    if (
      e.target.closest(".bracket-match-card") ||
      e.target.closest(".lvup-match-box") ||
      e.target.closest(".lvup-standing-slot") ||
      e.target.closest(".lvup-ctrl-btn") ||
      e.target.closest(".bracket-zoom-bar") ||
      e.target.closest(".bracket-minimap")
    ) {
      return;
    }
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handleViewportPointerMove = (e) => {
    if (!isPanning) return;
    setPan({
      x: panStartRef.current.panX + (e.clientX - panStartRef.current.x),
      y: panStartRef.current.panY + (e.clientY - panStartRef.current.y),
    });
  };

  const handleViewportPointerUp = () => {
    setIsPanning(false);
  };

  // Non-passive wheel listener for smooth zoom without console warning
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.08 : -0.08;
        setZoom((prev) => Number(Math.max(0.35, Math.min(1.5, prev + delta)).toFixed(2)));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bracket.format, swissSubView]);

  const minimapWidth = 220;
  const minimapHeight = 124;
  const miniScale = Math.min(minimapWidth / layout.width, minimapHeight / layout.height);

  const handleMinimapClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = (e.clientX - rect.left) / miniScale;
    const clickY = (e.clientY - rect.top) / miniScale;
    setPan({
      x: viewportSize.width / 2 - clickX * zoom,
      y: viewportSize.height / 2 - clickY * zoom,
    });
  };

  const selectedMatch = useMemo(() => {
    if (!selectedMatchRef) return null;
    if (selectedMatchRef.scope === "swiss") {
      const rObj = (bracket.swissRounds || [])[selectedMatchRef.roundIndex];
      return rObj?.matches?.[selectedMatchRef.matchId] || null;
    }
    return bracket.playoffs?.[selectedMatchRef.matchId] || null;
  }, [bracket.playoffs, bracket.swissRounds, selectedMatchRef]);

  const handleSaveMatch = (payload) => {
    if (!selectedMatchRef) return;
    if (selectedMatchRef.scope === "swiss") {
      updateBracket((prev) => {
        const rounds = (prev.swissRounds || []).map((r, idx) => {
          if (idx !== selectedMatchRef.roundIndex) return r;
          const m = r.matches?.[selectedMatchRef.matchId];
          if (!m) return r;
          const nextWinner =
            payload.winnerId &&
            (payload.winnerId === m.teamIds[0] || payload.winnerId === m.teamIds[1])
              ? payload.winnerId
              : null;
          const nextLoser = nextWinner
            ? nextWinner === m.teamIds[0]
              ? m.teamIds[1]
              : m.teamIds[0]
            : null;
          return {
            ...r,
            matches: {
              ...r.matches,
              [m.id]: {
                ...m,
                scores: payload.scores,
                bestOf: payload.bestOf,
                status: payload.status,
                winnerId: nextWinner,
                loserId: nextLoser,
                schedule: payload.schedule,
                note: payload.note,
              },
            },
          };
        });

        // Auto-update Single Elimination Playoffs with ONLY teams that have won 3 matches
        const updatedStandings = computeSwissStandings(prev.teams, rounds);
        const only3Wins = updatedStandings.filter((s) => s.status === "qualified");
        const poStarted = Object.values(prev.playoffs || {}).some((pm) => pm.winnerId);
        const nextPlayoffs =
          poStarted || prev.playoffsCustomized
            ? mergeQualifiedIntoCustomPlayoffs(prev.playoffs, only3Wins)
            : buildPlayoffs8Matches(only3Wins, prev.includeThirdPlace);

        return {
          ...prev,
          swissRounds: rounds,
          playoffs: nextPlayoffs,
        };
      });
    } else {
      updateBracket((prev) => ({
        ...prev,
        playoffs: applyMatchOutcome(
          prev.playoffs || {},
          selectedMatchRef.matchId,
          payload
        ),
      }));
    }
    setSelectedMatchRef(null);
  };

  // Current active step for BTC Guide Bar

  return (
    <div className="bracket-page">
      <header className="bracket-header">
        <div className="bracket-topbar">
          <div className="bracket-title-group">
            {editMode ? (
              <input
                type="text"
                className="bracket-title-input"
                value={String(bracket.title || "").replace(/16 Đội/g, "16 Teams")}
                onChange={(e) =>
                  updateBracket((prev) => ({ ...prev, title: e.target.value }))
                }
                aria-label={t("bracket.pageTitle")}
              />
            ) : (
              <h1 className="bracket-title-readonly">{String(bracket.title || "").replace(/16 Đội/g, "16 Teams")}</h1>
            )}
            <span className="bracket-badge">{t("bracket.badge16")}</span>
            {loadingInitialTeams && (
              <span className="bracket-cloud-pill">{t("bracket.swissLoadingTeams")}</span>
            )}
            <span className="bracket-cloud-pill">
              {cloudStatus === "saving"
                ? t("bracket.cloudSaving")
                : cloudStatus === "error"
                ? t("bracket.cloudError")
                : t("bracket.cloudSynced")}
            </span>
          </div>

          <div className="bracket-header-actions">
            {canEdit ? (
              <button
                type="button"
                className={`bracket-btn ${editMode ? "gold" : ""}`}
                onClick={() => setEditModePref((v) => !v)}
              >
                {editMode ? t("bracket.modeEdit") : t("bracket.modeView")}
              </button>
            ) : (
              <span className="bracket-cloud-pill" title={t("bracket.btcOnlyViewNotice")}>
                {t("bracket.btcOnlyViewNotice")}
              </span>
            )}

            {editMode && (
              <button
                type="button"
                className="bracket-btn primary"
                onClick={() => setDrawerOpen(true)}
              >
                {t("bracket.manageTeams")}
              </button>
            )}

            <button type="button" className="bracket-btn" onClick={handleShare}>
              {copiedShare ? t("bracket.copiedLink") : t("bracket.shareBracket")}
            </button>

            <div className="bracket-more-wrap" ref={moreMenuRef}>
              <button
                type="button"
                className={`bracket-btn ${moreMenuOpen ? "gold" : ""}`}
                aria-expanded={moreMenuOpen}
                aria-haspopup="menu"
                onClick={() => setMoreMenuOpen((v) => !v)}
                title="More actions"
              >
                ⋯
              </button>
              {moreMenuOpen && (
                <div className="bracket-more-menu" role="menu">
                  {(!isSwissMode || bracket.showKnockout) && (
                    <button
                      type="button"
                      className="bracket-more-item"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        exportBracketAsPng(bracket, roundLabelResolver, theme);
                      }}
                    >
                      {t("bracket.exportPng")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="bracket-more-item"
                    role="menuitem"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      handleExportJson();
                    }}
                  >
                    {t("bracket.exportJson")}
                  </button>
                  {editMode && (
                    <>
                      <button
                        type="button"
                        className="bracket-more-item"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                      >
                        {t("bracket.importJson")}
                      </button>
                      <div className="bracket-more-sep" />
                      <button
                        type="button"
                        className="bracket-more-item danger"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          handleResetScores();
                        }}
                      >
                        {t("bracket.resetScores")}
                      </button>
                    </>
                  )}
                </div>
              )}
              {editMode && (
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  style={{ display: "none" }}
                  onChange={handleImportJson}
                />
              )}
            </div>
          </div>
        </div>

        <div className="bracket-toolbar">
          <div className="bracket-toolbar-group">
            <div className="bracket-segmented" role="group" aria-label="Bracket Format">
              <button
                type="button"
                className={`bracket-seg-btn ${bracket.format === "swiss" ? "active" : ""}`}
                onClick={() => handleFormatChange("swiss")}
                disabled={!editMode}
              >
                {t("bracket.formatSwiss")}
              </button>
              <button
                type="button"
                className={`bracket-seg-btn ${bracket.format === "single" ? "active" : ""}`}
                onClick={() => handleFormatChange("single")}
                disabled={!editMode}
              >
                {t("bracket.formatSingle")}
              </button>
            </div>

            {isSwissMode && (
              <div className="bracket-segmented" role="group" aria-label="Swiss View">
                <button
                  type="button"
                  className={`bracket-seg-btn ${swissSubView === "board" ? "active" : ""}`}
                  onClick={() => setSwissSubView("board")}
                >
                  {t("bracket.lvupTabBoard")}
                </button>
                <button
                  type="button"
                  className={`bracket-seg-btn ${swissSubView === "standings" ? "active" : ""}`}
                  onClick={() => setSwissSubView("standings")}
                >
                  {t("bracket.lvupTabStandings")}
                </button>
              </div>
            )}

            {!isSwissMode && (
              <>
                <label className="bracket-toggle-chip">
                  <input
                    type="checkbox"
                    checked={Boolean(bracket.includeThirdPlace)}
                    disabled={!editMode}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      updateBracket((prev) => {
                        const prevPo = { ...(prev.playoffs || {}) };
                        const sf0 = prevPo["po-sf-0"];
                        const sf1 = prevPo["po-sf-1"];
                        if (sf0) {
                          prevPo["po-sf-0"] = {
                            ...sf0,
                            nextLose: checked
                              ? { matchId: "po-third-0", slot: 0 }
                              : null,
                          };
                        }
                        if (sf1) {
                          prevPo["po-sf-1"] = {
                            ...sf1,
                            nextLose: checked
                              ? { matchId: "po-third-0", slot: 1 }
                              : null,
                          };
                        }
                        if (checked) {
                          prevPo["po-third-0"] = prevPo["po-third-0"] || {
                            id: "po-third-0",
                            code: "3RD",
                            section: "third",
                            roundIndex: 2,
                            matchIndex: 1,
                            bestOf: 3,
                            status: "pending",
                            teamIds: [sf0?.loserId || null, sf1?.loserId || null],
                            scores: [0, 0],
                            winnerId: null,
                            loserId: null,
                            nextWin: null,
                            nextLose: null,
                            schedule: "",
                            note: "",
                          };
                        } else {
                          delete prevPo["po-third-0"];
                        }
                        return {
                          ...prev,
                          includeThirdPlace: checked,
                          playoffs: prevPo,
                        };
                      });
                    }}
                  />
                  {t("bracket.thirdPlaceToggle")}
                </label>
                {editMode && (
                  <button
                    type="button"
                    className="bracket-btn"
                    onClick={() =>
                      updateBracket((prev) => ({
                        ...prev,
                        playoffsCustomized: false,
                        playoffs: buildPlayoffs8Matches(
                          qualifiedTeams,
                          prev.includeThirdPlace
                        ),
                      }))
                    }
                  >
                    {t("bracket.playoffResetSeedBtn")}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="bracket-toolbar-right">
            <div className="bracket-podium-list">
              {isSwissMode && !bracket.showKnockout ? (
                <div className="bracket-podium-item">
                  <span className="bracket-podium-rank first">
                    {t("bracket.swissQualifiedCount", { count: qualifiedTeams.length })}
                  </span>
                  <span className="bracket-podium-name">
                    {`${t("bracket.swissStatusActive")}: ${activeTeamsCount} · ${t(
                      "bracket.swissStatusEliminated"
                    )}: ${swissStandings.filter((s) => s.status === "eliminated").length}`}
                  </span>
                </div>
              ) : (
                <>
                  <div className="bracket-podium-item">
                    <span className="bracket-podium-rank first">{t("bracket.championLabel")}</span>
                    <span className="bracket-podium-name">
                      {placements.champion ? placements.champion.name : "—"}
                    </span>
                  </div>
                  <div className="bracket-podium-item">
                    <span className="bracket-podium-rank second">{t("bracket.runnerUpLabel")}</span>
                    <span className="bracket-podium-name">
                      {placements.runnerUp ? placements.runnerUp.name : "—"}
                    </span>
                  </div>
                  {(bracket.format === "double" || bracket.includeThirdPlace) && (
                    <div className="bracket-podium-item">
                      <span className="bracket-podium-rank third">{t("bracket.thirdPlaceLabel")}</span>
                      <span className="bracket-podium-name">
                        {placements.third ? placements.third.name : "—"}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            {(!isSwissMode || swissSubView === "board") && (
              <div className="bracket-zoom-bar">
                <button
                  type="button"
                  className="bracket-zoom-btn"
                  onClick={() =>
                    setZoom((z) => Number(Math.max(0.35, z - 0.1).toFixed(2)))
                  }
                  title={t("bracket.zoomOut")}
                >
                  −
                </button>
                <span className="bracket-zoom-pct">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  className="bracket-zoom-btn"
                  onClick={() =>
                    setZoom((z) => Number(Math.min(1.5, z + 0.1).toFixed(2)))
                  }
                  title={t("bracket.zoomIn")}
                >
                  +
                </button>
                <button
                  type="button"
                  className="bracket-zoom-btn"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 16, y: 12 });
                  }}
                >
                  {t("bracket.zoomReset")}
                </button>
                <button type="button" className="bracket-zoom-btn" onClick={fitToScreen}>
                  {t("bracket.zoomFit")}
                </button>
                {(!isSwissMode || bracket.showKnockout) && (
                  <button
                    type="button"
                    className="bracket-zoom-btn"
                    onClick={() => setShowMinimap((v) => !v)}
                  >
                    {showMinimap ? t("bracket.minimapHide") : t("bracket.minimapShow")}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* SWISS STANDINGS TABLE SUB-VIEW */}
      {isSwissMode && swissSubView === "standings" ? (
        <main className="swiss-stage-layout" style={{ gridTemplateColumns: "1fr" }}>
          <section className="swiss-panel">
            <div className="swiss-panel-head">
              <h2 className="swiss-panel-title">{t("bracket.swissStandingsTitle")}</h2>
              {editMode && (
                <button
                  type="button"
                  className="bracket-btn gold"
                  onClick={() => {
                    handleTriggerKnockout();
                    setSwissSubView("board");
                  }}
                >
                  {t("bracket.lvupKnockoutBtn")}
                </button>
              )}
            </div>
            <table className="swiss-standings-table">
              <thead>
                <tr>
                  <th>{t("bracket.swissColRank")}</th>
                  <th>{t("bracket.swissColTeam")}</th>
                  <th>{t("bracket.swissColRecord")}</th>
                  <th>{t("bracket.swissColDiff")}</th>
                  <th>{t("bracket.swissColBh")}</th>
                  <th>{t("bracket.swissColStatus")}</th>
                </tr>
              </thead>
              <tbody>
                {swissStandings.map((row, idx) => (
                  <tr
                    key={row.teamId}
                    className={`swiss-standings-row ${row.status}`}
                  >
                    <td>{idx + 1}</td>
                    <td style={{ fontWeight: 700 }}>{row.team.name}</td>
                    <td>{row.record}</td>
                    <td>{row.mapDiff > 0 ? `+${row.mapDiff}` : row.mapDiff}</td>
                    <td>{row.buchholz}</td>
                    <td>
                      <span className={`swiss-status-pill ${row.status}`}>
                        {row.status === "qualified"
                          ? t("bracket.swissStatusQualified")
                          : row.status === "eliminated"
                          ? t("bracket.swissStatusEliminated")
                          : t("bracket.swissStatusActive")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </main>
      ) : (
        /* INTERACTIVE PAN & ZOOM CANVAS (LVUP Horizontal Swiss + Knockout BO3 OR Single/Double Elim) */
        <div
          ref={viewportRef}
          className={`bracket-viewport ${isPanning ? "panning" : ""}`}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerLeave={handleViewportPointerUp}
        >
          {isSwissMode ? (
            <div
              className="bracket-stage"
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              }}
            >
              <div className="lvup-swiss-board" ref={swissBoardRef}>
                <svg
                  className="lvup-swiss-svg"
                  width={swissConnectors.width}
                  height={swissConnectors.height}
                  aria-hidden="true"
                >
                  {swissConnectors.paths
                    .filter(
                      (p) =>
                        p.decided ||
                        (activeHighlightTeamId && p.teamId === activeHighlightTeamId)
                    )
                    .sort((a, b) => {
                      const aHL = a.teamId === activeHighlightTeamId ? 1 : 0;
                      const bHL = b.teamId === activeHighlightTeamId ? 1 : 0;
                      return aHL - bHL;
                    })
                    .map((p) => (
                      <path
                        key={p.id}
                        d={p.d}
                        className={`lvup-swiss-connector ${
                          activeHighlightTeamId === p.teamId ? "highlighted" : ""
                        }`}
                      />
                    ))}
                </svg>
                {currentSwissRounds.map((roundObj, rIdx) => {
                  const roundNum = roundObj.round;
                  const roundMatches = Object.values(roundObj.matches || {});
                  const isLastRound = rIdx === currentSwissRounds.length - 1;
                  const standingsAfterRound = computeSwissStandings(
                    bracket.teams,
                    currentSwissRounds.slice(0, roundNum)
                  );

                  // Apply drag override if any (strictly preserving W-L pool order)
                  const overrideIds = bracket.standingOverrides?.[roundNum];
                  let orderedStandings = standingsAfterRound;
                  if (Array.isArray(overrideIds)) {
                    const rankMap = new Map(overrideIds.map((id, i) => [id, i]));
                    const statusOrder = { qualified: 0, active: 1, eliminated: 2 };
                    orderedStandings = [...standingsAfterRound].sort((a, b) => {
                      if (statusOrder[a.status] !== statusOrder[b.status]) {
                        return statusOrder[a.status] - statusOrder[b.status];
                      }
                      if (b.wins !== a.wins) return b.wins - a.wins;
                      if (a.losses !== b.losses) return a.losses - b.losses;
                      return (rankMap.get(a.teamId) ?? 999) - (rankMap.get(b.teamId) ?? 999);
                    });
                  }

                  // Group by W-L record
                  const poolMap = new Map();
                  orderedStandings.forEach((s) => {
                    if (!poolMap.has(s.record)) {
                      poolMap.set(s.record, {
                        record: s.record,
                        status: s.status,
                        entries: [],
                      });
                    }
                    poolMap.get(s.record).entries.push(s);
                  });

                  const poolGroups = Array.from(poolMap.values()).sort((a, b) => {
                    const [aw, al] = a.record.split("-").map(Number);
                    const [bw, bl] = b.record.split("-").map(Number);
                    if (bw !== aw) return bw - aw;
                    return al - bl;
                  });

                  let runningRank = 1;

                  return (
                    <div key={roundNum} className="lvup-round-col">
                      <div className="lvup-round-header">
                        <span>ROUND {roundNum} &gt;</span>
                        <span>
                          {roundMatches.filter((m) => m.winnerId).length}/
                          {roundMatches.length}
                        </span>
                      </div>

                      <div className="lvup-round-body">
                        {/* Matches sub-column */}
                        <div className="lvup-matches-col">
                          {roundMatches.map((m) => {
                            const tA = m.teamIds[0] ? teamMap.get(m.teamIds[0]) : null;
                            const tB = m.teamIds[1] ? teamMap.get(m.teamIds[1]) : null;

                            return (
                              <div
                                key={m.id}
                                className={`lvup-match-box ${
                                  m.status === "live" ? "live" : ""
                                }`}
                                onClick={() =>
                                  setSelectedMatchRef({
                                    scope: "swiss",
                                    roundIndex: rIdx,
                                    matchId: m.id,
                                  })
                                }
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    setSelectedMatchRef({
                                      scope: "swiss",
                                      roundIndex: rIdx,
                                      matchId: m.id,
                                    });
                                  }
                                }}
                              >
                                <div className="lvup-match-submeta">
                                  <span>
                                    {m.pool} · BO{m.bestOf}
                                  </span>
                                  {m.status === "live" && (
                                    <span style={{ color: "var(--team1-text)" }}>LIVE</span>
                                  )}
                                </div>
                                {[0, 1].map((slot) => {
                                  const tm = slot === 0 ? tA : tB;
                                  const isW = Boolean(tm && m.winnerId === tm.id);
                                  const isL = Boolean(tm && m.loserId === tm.id);
                                  const isHL = Boolean(
                                    tm && activeHighlightTeamId === tm.id
                                  );
                                  const canDragR1 =
                                    editMode &&
                                    roundNum === 1 &&
                                    !m.winnerId &&
                                    Boolean(tm);

                                  return (
                                    <div
                                      key={slot}
                                      data-swiss-match-team="true"
                                      data-round={roundNum}
                                      data-team-id={tm ? tm.id : ""}
                                      data-decided={Boolean(m.winnerId)}
                                      draggable={canDragR1}
                                      onDragStart={(e) => {
                                        if (!canDragR1) return;
                                        e.stopPropagation();
                                        setDragR1Slot({
                                          matchId: m.id,
                                          slot,
                                          teamId: tm.id,
                                        });
                                      }}
                                      onDragOver={(e) => {
                                        if (canDragR1 && dragR1Slot) e.preventDefault();
                                      }}
                                      onDrop={(e) => {
                                        if (!canDragR1 || !dragR1Slot) return;
                                        e.stopPropagation();
                                        handleR1MatchDrop(m.id, slot);
                                      }}
                                      style={canDragR1 ? { cursor: "grab" } : undefined}
                                      className={`lvup-match-row ${isW ? "winner" : ""} ${
                                        isL ? "loser" : ""
                                      } ${isHL ? "highlighted" : ""}`}
                                      onMouseEnter={() => tm && setHoveredTeamId(tm.id)}
                                      onMouseLeave={() => setHoveredTeamId(null)}
                                    >
                                      <span className="lvup-slot-name">
                                        {tm ? tm.name : t("bracket.tbd")}
                                      </span>
                                      {canDragR1 && (
                                        <span className="lvup-slot-drag">
                                          <DragHandleIcon />
                                        </span>
                                      )}
                                      <span className="lvup-match-score">
                                        {tm ? m.scores?.[slot] ?? 0 : "-"}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>

                        {/* Standings Pool sub-column */}
                        <div className="lvup-standings-col">
                          {poolGroups.map((pg) => (
                            <div key={pg.record} className="lvup-pool-group">
                              <span
                                className={`lvup-pool-pill ${
                                  pg.status === "qualified"
                                    ? "qualified"
                                    : pg.status === "eliminated"
                                    ? "eliminated"
                                    : ""
                                }`}
                              >
                                {pg.record.replace("-", " - ")}
                              </span>
                              {pg.entries.map((entry) => {
                                const displayRank = runningRank++;
                                const isHL = activeHighlightTeamId === entry.teamId;
                                const canDrag =
                                  editMode && isLastRound && entry.status === "active";

                                return (
                                  <div
                                    key={entry.teamId}
                                    data-swiss-standing="true"
                                    data-round={roundNum}
                                    data-team-id={entry.teamId}
                                    className={`lvup-standing-slot ${entry.status} ${
                                      isHL ? "highlighted" : ""
                                    }`}
                                    draggable={canDrag}
                                    onDragStart={() =>
                                      canDrag &&
                                      setDragItem({
                                        roundNumber: roundNum,
                                        poolKey: pg.record,
                                        teamId: entry.teamId,
                                      })
                                    }
                                    onDragOver={(e) => {
                                      if (canDrag) e.preventDefault();
                                    }}
                                    onDrop={() =>
                                      canDrag &&
                                      handleStandingDrop(
                                        roundNum,
                                        pg.record,
                                        entry.teamId,
                                        pg.entries
                                      )
                                    }
                                    onMouseEnter={() => setHoveredTeamId(entry.teamId)}
                                    onMouseLeave={() => setHoveredTeamId(null)}
                                    onClick={() =>
                                      setPinnedTeamId((prev) =>
                                        prev === entry.teamId ? null : entry.teamId
                                      )
                                    }
                                  >
                                    <span className="lvup-slot-rank">#{displayRank}</span>
                                    <span className="lvup-slot-name">
                                      {entry.team.name}
                                    </span>
                                    {entry.status === "qualified" && (
                                      <span className="lvup-slot-trophy">
                                        <TrophyIcon />
                                      </span>
                                    )}
                                    {canDrag && (
                                      <span className="lvup-slot-drag">
                                        <DragHandleIcon />
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ))}

                          {/* LVUP Round Action Controls on the latest round */}
                          {editMode && isLastRound && (
                            <div className="lvup-round-controls">
                              <button
                                type="button"
                                className="lvup-ctrl-btn"
                                onClick={handleClearLatestRoundResults}
                              >
                                {t("bracket.lvupClearResults")}
                              </button>
                              {currentSwissRounds.length > 1 && (
                                <button
                                  type="button"
                                  className="lvup-ctrl-btn"
                                  onClick={handleDeleteLastRound}
                                >
                                  {t("bracket.lvupDeleteRound")}
                                </button>
                              )}
                              {currentSwissRounds.length < 5 && (
                                <button
                                  type="button"
                                  className="lvup-ctrl-btn proceed"
                                  disabled={!canProceedRound}
                                  onClick={handleProceedNextRound}
                                >
                                  {t("bracket.lvupProceedRound", {
                                    round: currentSwissRounds.length + 1,
                                  })}
                                </button>
                              )}
                              <button
                                type="button"
                                className="lvup-ctrl-btn knockout"
                                disabled={qualifiedTeams.length === 0}
                                onClick={handleTriggerKnockout}
                              >
                                {t("bracket.lvupKnockoutBtn")}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Stage 2: 8-Team Single Elimination BO3 Knockout right next to Round 5 */}
                {bracket.showKnockout && (
                  <div className="lvup-knockout-stage">
                    <div className="lvup-round-header">
                      <span>{t("bracket.tabPlayoffsStage")}</span>
                    </div>
                    <div
                      className="lvup-knockout-canvas"
                      style={{ width: layout.width, height: layout.height }}
                    >
                      <svg
                        className="bracket-svg-layer"
                        width={layout.width}
                        height={layout.height}
                        aria-hidden="true"
                      >
                        {layout.connectors.map((c) => {
                          const midX = c.x1 + (c.x2 - c.x1) * 0.5;
                          const d = `M ${c.x1} ${c.y1} H ${midX} V ${c.y2} H ${c.x2}`;
                          const isHighlighted = Boolean(
                            activeHighlightTeamId && c.teamId === activeHighlightTeamId
                          );
                          const classes = [
                            "bracket-connector",
                            c.teamId ? "decided" : "",
                            isHighlighted ? "highlighted" : "",
                          ]
                            .filter(Boolean)
                            .join(" ");
                          return <path key={c.id} d={d} className={classes} />;
                        })}
                      </svg>

                      {layout.roundLabels.map((lbl) => (
                        <div
                          key={lbl.id}
                          className="bracket-round-label"
                          style={{ left: lbl.x, top: lbl.y }}
                        >
                          {roundLabelResolver(lbl)}
                        </div>
                      ))}

                      {bracket.includeThirdPlace && layout.positions["po-third-0"] && (
                        <div
                          className="bracket-round-label"
                          style={{
                            left: layout.positions["po-third-0"].x,
                            top: layout.positions["po-third-0"].y - 24,
                          }}
                        >
                          {t("bracket.roundThird")}
                        </div>
                      )}

                      {Object.entries(layout.positions).map(([matchId, pos]) => {
                        const match = activeTreeMatches[matchId];
                        if (!match) return null;
                        const hasHighlight =
                          activeHighlightTeamId &&
                          match.teamIds.includes(activeHighlightTeamId);

                        return (
                          <div
                            key={matchId}
                            className={`bracket-match-card ${
                              match.status === "live" ? "live" : ""
                            } ${hasHighlight ? "highlighted" : ""}`}
                            style={{
                              left: pos.x,
                              top: pos.y,
                              width: pos.w,
                              height: pos.h,
                            }}
                            onClick={() =>
                              setSelectedMatchRef({ scope: "playoffs", matchId })
                            }
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedMatchRef({ scope: "playoffs", matchId });
                              }
                            }}
                          >
                            <div className="bracket-match-meta">
                              <span>
                                {match.code} · BO{match.bestOf}
                              </span>
                              {match.status === "live" && (
                                <span className="bracket-live-tag">
                                  <span className="bracket-live-dot" />
                                  {t("bracket.statusLive")}
                                </span>
                              )}
                            </div>

                            {[0, 1].map((slot) => {
                              const teamId = match.teamIds[slot];
                              const team = teamId ? teamMap.get(teamId) : null;
                              const isWinner = Boolean(teamId && match.winnerId === teamId);
                              const isLoser = Boolean(teamId && match.loserId === teamId);
                              const isTeamHighlighted = Boolean(
                                teamId && activeHighlightTeamId === teamId
                              );

                              const canDragQf =
                                editMode &&
                                matchId.startsWith("po-qf-") &&
                                !match.winnerId;

                              return (
                                <div
                                  key={slot}
                                  draggable={canDragQf && Boolean(team)}
                                  onDragStart={(e) => {
                                    if (!canDragQf || !team) return;
                                    e.stopPropagation();
                                    setDragPlayoffSlot({ matchId, slot });
                                  }}
                                  onDragOver={(e) => {
                                    if (canDragQf && dragPlayoffSlot) e.preventDefault();
                                  }}
                                  onDrop={(e) => {
                                    if (!canDragQf || !dragPlayoffSlot) return;
                                    e.stopPropagation();
                                    handlePlayoffSlotDrop(matchId, slot);
                                  }}
                                  style={
                                    canDragQf && team ? { cursor: "grab" } : undefined
                                  }
                                  className={`bracket-team-row ${isWinner ? "winner" : ""} ${
                                    isLoser ? "loser" : ""
                                  } ${!team ? "tbd" : ""} ${
                                    isTeamHighlighted ? "team-highlight" : ""
                                  }`}
                                  onMouseEnter={() => teamId && setHoveredTeamId(teamId)}
                                  onMouseLeave={() => setHoveredTeamId(null)}
                                >
                                  <span className="bracket-team-seed">
                                    {team ? `#${team.seed}` : "—"}
                                  </span>
                                  <span className="bracket-team-name">
                                    {team ? team.name : t("bracket.tbd")}
                                  </span>
                                  {canDragQf && team && (
                                    <span className="lvup-slot-drag">
                                      <DragHandleIcon />
                                    </span>
                                  )}
                                  <span className="bracket-team-score">
                                    {team ? match.scores?.[slot] ?? 0 : "-"}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Single Elimination / Double Elimination 16 Teams Canvas */
            <div
              className="bracket-stage"
              style={{
                width: layout.width,
                height: layout.height,
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              }}
            >
              <svg
                className="bracket-svg-layer"
                width={layout.width}
                height={layout.height}
                aria-hidden="true"
              >
                {layout.dividerY && (
                  <line
                    x1={32}
                    y1={layout.dividerY}
                    x2={layout.width - 32}
                    y2={layout.dividerY}
                    className="bracket-divider-line"
                  />
                )}
                {layout.connectors.map((c) => {
                  const midX = c.x1 + (c.x2 - c.x1) * 0.5;
                  const d = `M ${c.x1} ${c.y1} H ${midX} V ${c.y2} H ${c.x2}`;
                  const isHighlighted = Boolean(
                    activeHighlightTeamId && c.teamId === activeHighlightTeamId
                  );
                  const classes = [
                    "bracket-connector",
                    c.teamId ? "decided" : "",
                    isHighlighted ? "highlighted" : "",
                    c.dashed ? "dashed" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return <path key={c.id} d={d} className={classes} />;
                })}
              </svg>

              {bracket.format === "double" && (
                <>
                  <div className="bracket-section-banner" style={{ top: 8 }}>
                    {t("bracket.ubSection")}
                  </div>
                  {layout.dividerY && (
                    <div
                      className="bracket-section-banner"
                      style={{ top: layout.dividerY + 12 }}
                    >
                      {t("bracket.lbSection")}
                    </div>
                  )}
                </>
              )}

              {layout.roundLabels.map((lbl) => (
                <div
                  key={lbl.id}
                  className="bracket-round-label"
                  style={{ left: lbl.x, top: lbl.y }}
                >
                  {roundLabelResolver(lbl)}
                </div>
              ))}

              {bracket.includeThirdPlace && layout.positions["third-0"] && (
                <div
                  className="bracket-round-label"
                  style={{
                    left: layout.positions["third-0"].x,
                    top: layout.positions["third-0"].y - 24,
                  }}
                >
                  {t("bracket.roundThird")}
                </div>
              )}

              {Object.entries(layout.positions).map(([matchId, pos]) => {
                const match = activeTreeMatches[matchId];
                if (!match) return null;
                const hasHighlight =
                  activeHighlightTeamId && match.teamIds.includes(activeHighlightTeamId);

                return (
                  <div
                    key={matchId}
                    className={`bracket-match-card ${match.status === "live" ? "live" : ""} ${
                      hasHighlight ? "highlighted" : ""
                    }`}
                    style={{
                      left: pos.x,
                      top: pos.y,
                      width: pos.w,
                      height: pos.h,
                    }}
                    onClick={() => setSelectedMatchRef({ scope: "tree", matchId })}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedMatchRef({ scope: "tree", matchId });
                      }
                    }}
                  >
                    <div className="bracket-match-meta">
                      <span>
                        {match.code} · BO{match.bestOf}
                      </span>
                      {match.status === "live" && (
                        <span className="bracket-live-tag">
                          <span className="bracket-live-dot" />
                          {t("bracket.statusLive")}
                        </span>
                      )}
                    </div>

                    {[0, 1].map((slot) => {
                      const teamId = match.teamIds[slot];
                      const team = teamId ? teamMap.get(teamId) : null;
                      const isWinner = Boolean(teamId && match.winnerId === teamId);
                      const isLoser = Boolean(teamId && match.loserId === teamId);
                      const isTeamHighlighted = Boolean(
                        teamId && activeHighlightTeamId === teamId
                      );

                      const canDragQf =
                        editMode &&
                        matchId.startsWith("po-qf-") &&
                        !match.winnerId;

                      return (
                        <div
                          key={slot}
                          draggable={canDragQf && Boolean(team)}
                          onDragStart={(e) => {
                            if (!canDragQf || !team) return;
                            e.stopPropagation();
                            setDragPlayoffSlot({ matchId, slot });
                          }}
                          onDragOver={(e) => {
                            if (canDragQf && dragPlayoffSlot) e.preventDefault();
                          }}
                          onDrop={(e) => {
                            if (!canDragQf || !dragPlayoffSlot) return;
                            e.stopPropagation();
                            handlePlayoffSlotDrop(matchId, slot);
                          }}
                          style={canDragQf && team ? { cursor: "grab" } : undefined}
                          className={`bracket-team-row ${isWinner ? "winner" : ""} ${
                            isLoser ? "loser" : ""
                          } ${!team ? "tbd" : ""} ${
                            isTeamHighlighted ? "team-highlight" : ""
                          }`}
                          onMouseEnter={() => teamId && setHoveredTeamId(teamId)}
                          onMouseLeave={() => setHoveredTeamId(null)}
                        >
                          <span className="bracket-team-seed">
                            {team ? `#${team.seed}` : "—"}
                          </span>
                          <span className="bracket-team-name">
                            {team ? team.name : t("bracket.tbd")}
                          </span>
                          {canDragQf && team && (
                            <span className="lvup-slot-drag">
                              <DragHandleIcon />
                            </span>
                          )}
                          <span className="bracket-team-score">
                            {team ? match.scores?.[slot] ?? 0 : "-"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}

          {showMinimap && (!isSwissMode || bracket.showKnockout) && (
            <div className="bracket-minimap">
              <div className="bracket-minimap-head">
                <span>Mini-map</span>
                <span>
                  {isSwissMode
                    ? "PO-8 BO3"
                    : bracket.format === "double"
                    ? "DE-16"
                    : "SE-16"}
                </span>
              </div>
              <div className="bracket-minimap-canvas" onClick={handleMinimapClick}>
                {Object.entries(layout.positions).map(([matchId, pos]) => {
                  const m = activeTreeMatches[matchId];
                  return (
                    <div
                      key={matchId}
                      className={`bracket-minimap-node ${
                        m?.winnerId ? "decided" : ""
                      } ${m?.status === "live" ? "live" : ""}`}
                      style={{
                        left: pos.x * miniScale,
                        top: pos.y * miniScale,
                        width: Math.max(4, pos.w * miniScale),
                        height: Math.max(3, pos.h * miniScale),
                      }}
                    />
                  );
                })}
                <div
                  className="bracket-minimap-rect"
                  style={{
                    left: (-pan.x / zoom) * miniScale,
                    top: (-pan.y / zoom) * miniScale,
                    width: (viewportSize.width / zoom) * miniScale,
                    height: (viewportSize.height / zoom) * miniScale,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Clean LVUP-style Set Score Modal */}
      {selectedMatch && (
        <SetScoreModal
          match={selectedMatch}
          teamMap={teamMap}
          editMode={editMode}
          t={t}
          onClose={() => setSelectedMatchRef(null)}
          onSave={handleSaveMatch}
        />
      )}

      {/* 16 Teams & Seeding Drawer */}
      {drawerOpen && (
        <TeamsDrawer
          teams={bracket.teams}
          t={t}
          onClose={() => setDrawerOpen(false)}
          onApply={(nextTeams) => {
            rebuildBracket(bracket.format, bracket.seedingMode, nextTeams);
            setDrawerOpen(false);
          }}
        />
      )}
    </div>
  );
}

function SetScoreModal({ match, teamMap, editMode, t, onClose, onSave }) {
  const isPlayoffMatch = match.section === "po" || match.section === "third";
  const maxScore = isPlayoffMatch ? 2 : 1;
  const [scores, setScores] = useState([
    Math.min(maxScore, match.scores?.[0] ?? 0),
    Math.min(maxScore, match.scores?.[1] ?? 0),
  ]);
  const [winnerId, setWinnerId] = useState(match.winnerId || null);
  const [status, setStatus] = useState(match.status || "pending");

  const teamA = match.teamIds[0] ? teamMap.get(match.teamIds[0]) : null;
  const teamB = match.teamIds[1] ? teamMap.get(match.teamIds[1]) : null;

  const handleScoreChange = (slot, nextVal) => {
    const val = Math.max(0, Math.min(maxScore, Number(nextVal) || 0));
    const updated = [...scores];
    updated[slot] = val;
    if (maxScore === 1 && val === 1) {
      updated[slot === 0 ? 1 : 0] = 0;
    }
    setScores(updated);

    if (updated[0] > updated[1] && match.teamIds[0]) {
      setWinnerId(match.teamIds[0]);
      setStatus("completed");
    } else if (updated[1] > updated[0] && match.teamIds[1]) {
      setWinnerId(match.teamIds[1]);
      setStatus("completed");
    } else {
      setWinnerId(null);
      setStatus("pending");
    }
  };

  return (
    <div className="bracket-overlay" onClick={onClose}>
      <div className="bracket-modal" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="bracket-modal-head">
          <h2 className="bracket-modal-title">
            {t("bracket.setScoreTitle", { code: match.code })}
          </h2>
          <button type="button" className="bracket-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="bracket-modal-body">
          <div className="bracket-score-box">
            {[0, 1].map((slot) => {
              const team = slot === 0 ? teamA : teamB;
              const isWinner = Boolean(team && winnerId === team.id);
              return (
                <div
                  key={slot}
                  className={`bracket-score-row ${isWinner ? "winner" : ""}`}
                >
                  <div className="bracket-score-team">
                    {team ? team.name : t("bracket.tbd")}
                  </div>
                  <div className="bracket-score-controls">
                    {editMode && team ? (
                      <>
                        <button
                          type="button"
                          className="bracket-step-btn"
                          onClick={() => handleScoreChange(slot, scores[slot] - 1)}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={maxScore}
                          className="bracket-score-input"
                          value={scores[slot]}
                          onChange={(e) => handleScoreChange(slot, e.target.value)}
                        />
                        <button
                          type="button"
                          className="bracket-step-btn"
                          onClick={() => handleScoreChange(slot, scores[slot] + 1)}
                        >
                          +
                        </button>
                      </>
                    ) : (
                      <span className="bracket-team-score">{scores[slot]}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bracket-modal-foot">
          <button type="button" className="bracket-btn" onClick={onClose}>
            {t("bracket.setScoreCancel")}
          </button>
          {editMode && (
            <button
              type="button"
              className="bracket-btn primary"
              onClick={() =>
                onSave({
                  scores,
                  bestOf: match.bestOf || (isPlayoffMatch ? 3 : 1),
                  status,
                  winnerId,
                  schedule: match.schedule || "",
                  note: match.note || "",
                })
              }
            >
              ✓ {t("bracket.setScoreConfirm")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function TeamsDrawer({ teams, t, onClose, onApply }) {
  const [draftTeams, setDraftTeams] = useState(() =>
    teams.length === TEAM_COUNT
      ? teams.map((tm) => ({ ...tm }))
      : createDefaultTeams(TEAM_COUNT)
  );
  const [bulkText, setBulkText] = useState("");
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [sheetMsg, setSheetMsg] = useState("");

  const handleLoadFromSheet = async () => {
    setLoadingSheet(true);
    setSheetMsg("");
    try {
      const sheetTeams = await fetchTournamentTeams({ forceRefresh: true });
      if (Array.isArray(sheetTeams) && sheetTeams.length > 0) {
        setDraftTeams(mapSheetTeamsTo16(sheetTeams));
        setSheetMsg(
          t("bracket.drawerLoadSuccess", {
            count: Math.min(sheetTeams.length, TEAM_COUNT),
          })
        );
      }
    } finally {
      setLoadingSheet(false);
    }
  };

  const handleApplyBulk = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, TEAM_COUNT);
    if (lines.length === 0) return;

    const next = Array.from({ length: TEAM_COUNT }, (_, idx) => ({
      id: `team-${idx + 1}`,
      seed: idx + 1,
      name: lines[idx] || "BYE",
      isBye: !lines[idx],
    }));
    setDraftTeams(next);
    setBulkText("");
  };

  const handleShuffle = () => {
    setDraftTeams((prev) => shuffleTeamsList(prev));
  };

  return (
    <div className="bracket-drawer-overlay" onClick={onClose}>
      <div className="bracket-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="bracket-modal-head">
          <h2 className="bracket-modal-title">{t("bracket.drawerTitle")}</h2>
          <button type="button" className="bracket-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="bracket-modal-body">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="bracket-btn primary"
              onClick={handleLoadFromSheet}
              disabled={loadingSheet}
            >
              {loadingSheet
                ? t("bracket.drawerLoadingSheet")
                : t("bracket.drawerLoadSheet")}
            </button>
            <button type="button" className="bracket-btn" onClick={handleShuffle}>
              {t("bracket.drawerShuffle")}
            </button>
          </div>
          {sheetMsg && (
            <div style={{ fontSize: 12.5, color: "var(--status-success-text)" }}>
              {sheetMsg}
            </div>
          )}

          <div className="bracket-field">
            <label>{t("bracket.drawerBulkLabel")}</label>
            <textarea
              className="bracket-textarea"
              value={bulkText}
              placeholder={t("bracket.drawerBulkPlaceholder")}
              onChange={(e) => setBulkText(e.target.value)}
            />
            <button
              type="button"
              className="bracket-btn"
              onClick={handleApplyBulk}
              disabled={!bulkText.trim()}
            >
              {t("bracket.drawerBulkApply")}
            </button>
          </div>

          <div className="bracket-team-grid">
            {draftTeams.map((tm, idx) => (
              <div key={tm.id} className="bracket-team-edit-row">
                <span className="bracket-seed-pill">#{idx + 1}</span>
                <input
                  type="text"
                  className="bracket-input"
                  value={tm.name}
                  disabled={tm.isBye}
                  placeholder={t("bracket.drawerTeamPlaceholder", { seed: idx + 1 })}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftTeams((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, name: val, seed: idx + 1 } : item
                      )
                    );
                  }}
                />
                <label className="bracket-toggle-chip">
                  <input
                    type="checkbox"
                    checked={Boolean(tm.isBye)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setDraftTeams((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                isBye: checked,
                                name: checked
                                  ? "BYE"
                                  : item.name === "BYE"
                                  ? `Team ${idx + 1}`
                                  : item.name,
                              }
                            : item
                        )
                      );
                    }}
                  />
                  {t("bracket.drawerByeLabel")}
                </label>
              </div>
            ))}
          </div>
        </div>

        <div className="bracket-modal-foot">
          <button type="button" className="bracket-btn" onClick={onClose}>
            {t("bracket.modalClose")}
          </button>
          <button
            type="button"
            className="bracket-btn primary"
            onClick={() =>
              onApply(
                draftTeams.map((tm, idx) => ({
                  ...tm,
                  seed: idx + 1,
                }))
              )
            }
          >
            {t("bracket.drawerSaveTeams")}
          </button>
        </div>
      </div>
    </div>
  );
}
