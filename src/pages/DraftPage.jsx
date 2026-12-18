import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import "../styles/draft.css";
import { get, onValue, ref, remove, set, update } from "firebase/database";
import { db } from "../firebase";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import LineupStage from "../components/LineupStage";
import HsrFilterIcons from "../components/HsrFilterIcons";
import DiscordLoginButton from "../components/DiscordLoginButton";

import { useDiscordAuth } from "../context/useDiscordAuth";
import { useLanguage } from "../context/LanguageContext";
import { resolveAssetUrl } from "../utils/assets";
import { computeCharacterWinRates } from "../utils/winRateStats";
import {
  getAllowedRoomRoles,
  isDiscordUserAllowedInRoom,
  isOfficialHostDiscord,
} from "../utils/discordAuth";
import {
  filterAndSortLightCones,
  getCharPath,
  isSignatureLightCone,
  matchesElementAndPath,
} from "../utils/hsrMeta";
import {
  decodeRoleParam,
  hashRoomPassword,
  isRoomSessionAuthorized,
  resolveRoleFromToken,
  saveRoomSessionAuth,
} from "../utils/roomPassword";
import { loadBalanceSheet } from "../utils/balanceSheet";
import {
  fetchTournamentTeams,
  getCachedTournamentTeams,
  normalizeTeamName,
} from "../utils/teamSheet";
import {
  CURRENT_DRAFT_FORMAT,
  resolveMatchDraftIndices,
} from "../utils/draftFormat";

const loadHostGachaModal = () => import("../components/HostGachaModal");
const HostGachaModal = lazy(loadHostGachaModal);

const DRAFT_ORDER = [
  // Phase 1 Ban: mỗi bên 2 (xen kẽ)
  "team1", // #1 (Ban 1)
  "team2", // #2 (Ban 1)
  "team1", // #3 (Ban 2)
  "team2", // #4 (Ban 2)
  // Phase 1 Pick: mỗi bên 2
  "team1", // #5 (Pick 1)
  "team2", // #6 (Pick 1)
  "team2", // #7 (Pick 2)
  "team1", // #8 (Pick 2)
  // Phase 2 Ban: mỗi bên 1
  "team2", // #9 (Ban 3)
  "team1", // #10 (Ban 3)
  // Phase 2 Pick: mỗi bên 6
  "team2", // #11 (Pick 3)
  "team1", // #12 (Pick 3)
  "team1", // #13 (Pick 4)
  "team2", // #14 (Pick 4)
  "team2", // #15 (Pick 5)
  "team1", // #16 (Pick 5)
  "team1", // #17 (Pick 6)
  "team2", // #18 (Pick 6)
  "team2", // #19 (Pick 7)
  "team1", // #20 (Pick 7)
  "team1", // #21 (Pick 8)
  "team2", // #22 (Pick 8)
];

const BAN_SLOTS_LIST = [0, 1, 2, 3, 8, 9];
const BAN_SLOTS_SET = new Set(BAN_SLOTS_LIST);
const CLOCK_START_INDEX = 2;
const LINEUP_TIMER_SECONDS = 120;

const TEAM1_SLOTS = [
  { cls: "slot slot-1", index: 0 },
  { cls: "slot slot-3", index: 2 },
  { cls: "slot-half pick-slot-5", index: 4 },
  { cls: "slot-half pick-slot-8", index: 7 },
  { cls: "slot slot-10", index: 9 },
  { cls: "slot-half pick-slot-12", index: 11 },
  { cls: "slot-half pick-slot-13", index: 12 },
  { cls: "slot-half pick-slot-16", index: 15 },
  { cls: "slot-half pick-slot-17", index: 16 },
  { cls: "slot-half pick-slot-20", index: 19 },
  { cls: "slot-half pick-slot-21", index: 20 },
];

const TEAM2_SLOTS = [
  { cls: "slot slot-2", index: 1 },
  { cls: "slot slot-4", index: 3 },
  { cls: "slot-half pick-slot-6", index: 5 },
  { cls: "slot-half pick-slot-7", index: 6 },
  { cls: "slot slot-9", index: 8 },
  { cls: "slot-half pick-slot-11", index: 10 },
  { cls: "slot-half pick-slot-14", index: 13 },
  { cls: "slot-half pick-slot-15", index: 14 },
  { cls: "slot-half pick-slot-18", index: 17 },
  { cls: "slot-half pick-slot-19", index: 18 },
  { cls: "slot-half pick-slot-22", index: 21 },
];

const TEAM1_SLOT_INDICES = new Set(TEAM1_SLOTS.map((s) => s.index));
const TEAM2_SLOT_INDICES = new Set(TEAM2_SLOTS.map((s) => s.index));
const TEAM1_PICK_INDICES = TEAM1_SLOTS.filter((s) => !BAN_SLOTS_SET.has(s.index)).map((s) => s.index);
const TEAM2_PICK_INDICES = TEAM2_SLOTS.filter((s) => !BAN_SLOTS_SET.has(s.index)).map((s) => s.index);
const TEAM1_PICK_SET = new Set(TEAM1_PICK_INDICES);
const TEAM2_PICK_SET = new Set(TEAM2_PICK_INDICES);

function getCharacterVideoUrl(char) {
  if (!char) return "";
  if (typeof char === "string") {
    const slug = char.trim().replace(/\s+/g, "");
    return slug ? `/videos/characters/${slug}.webm` : "";
  }
  const imageFull = typeof char.imageFull === "string" ? char.imageFull.trim() : "";
  if (imageFull) {
    const fileName = imageFull.split("/").pop() || "";
    const slugFromFull = fileName.replace(/Full\.(png|jpg|jpeg|webp)$/i, "").replace(/\.(png|jpg|jpeg|webp)$/i, "");
    if (slugFromFull) return `/videos/characters/${slugFromFull}.webm`;
  }
  const slug = (char.characterName || "").trim().replace(/\s+/g, "");
  return slug ? `/videos/characters/${slug}.webm` : "";
}

const DEFAULT_LINEUP = {
  team1: { node1: [], node2: [] },
  team2: { node1: [], node2: [] },
};

const DEFAULT_LINEUP_PRIVATE = {
  team1: { node1: [], node2: [], slotGear: {} },
  team2: { node1: [], node2: [], slotGear: {} },
};

const DEFAULT_LINEUP_COMMITTED = {
  team1: false,
  team2: false,
};

function sanitizeTeamLineup(rawTeam, allowedPickSet, draftLength) {
  const seen = new Set();
  const cleanList = (arr) => {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const rawIdx of arr) {
      const idx = Number(rawIdx);
      if (
        Number.isInteger(idx) &&
        idx >= 0 &&
        idx < draftLength &&
        allowedPickSet.has(idx) &&
        !seen.has(idx) &&
        out.length < 4
      ) {
        seen.add(idx);
        out.push(idx);
      }
    }
    return out;
  };
  return {
    node1: cleanList(rawTeam?.node1),
    node2: cleanList(rawTeam?.node2),
  };
}

const BOSSES = [
  {
    name: "Harbinger of Death",
    image: "/images/bosses/DS.webp",
    showImage: "/images/bosses/DS.webp",
  },
  {
    name: "Nikador",
    image: "/images/bosses/Nikador.webp",
    showImage: "/images/bosses/Nikador.webp",
  },
  {
    name: "King Pom-Pom",
    image: "/images/bosses/Pompom.webp",
    showImage: "/images/bosses/Pompom.webp",
  },
];

const DEFAULT_MATCH_RESULT = {
  team1: { firstHalf: 0, secondHalf: 0, deaths: 0, penalty: 0 },
  team2: { firstHalf: 0, secondHalf: 0, deaths: 0, penalty: 0 },
  isFinalized: false,
};

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function computeLiveTeamClock(timerData, teamKey, nowMs) {
  const baseReserve = Number(timerData?.[teamKey]?.reserve ?? 600);
  const basePenalty = Number(timerData?.[teamKey]?.penalty ?? 0);
  const startedAt = Number(timerData?.turnStartedAt || 0);
  const isTicking = Boolean(
    startedAt > 0 && !timerData?.paused && timerData?.activeTeam === teamKey
  );

  if (!isTicking) {
    return { reserve: Math.max(0, baseReserve), penalty: Math.max(0, basePenalty), isTicking: false };
  }

  const elapsed = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const reserve = Math.max(0, baseReserve - elapsed);
  const overflow = Math.max(0, elapsed - baseReserve);
  return {
    reserve,
    penalty: Math.max(0, basePenalty + overflow),
    isTicking: true,
  };
}

function computeLiveLineupClock(lineupTimer, nowMs = Date.now()) {
  const baseRemaining = Number(lineupTimer?.remaining ?? LINEUP_TIMER_SECONDS);
  const startedAt = Number(lineupTimer?.startedAt || 0);
  const isTicking = Boolean(startedAt > 0 && !lineupTimer?.paused);
  if (!isTicking) {
    const safe = Math.max(0, baseRemaining);
    return { remaining: safe, isTicking: false, isExpired: safe <= 0 };
  }
  const elapsed = Math.max(0, Math.floor((nowMs - startedAt) / 1000));
  const remaining = Math.max(0, baseRemaining - elapsed);
  return {
    remaining,
    isTicking: remaining > 0,
    isExpired: remaining <= 0,
  };
}

function settleTimerSnapshot(timerData, nowMs = Date.now()) {
  const t1 = computeLiveTeamClock(timerData, "team1", nowMs);
  const t2 = computeLiveTeamClock(timerData, "team2", nowMs);
  return {
    activeTeam: timerData?.activeTeam || "team1",
    paused: Boolean(timerData?.paused),
    turnStartedAt: null,
    team1: { reserve: t1.reserve, penalty: t1.penalty },
    team2: { reserve: t2.reserve, penalty: t2.penalty },
  };
}

const TeamClockPair = memo(function TeamClockPair({ timerData, teamKey }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const shouldTick = Boolean(
    timerData?.turnStartedAt && !timerData?.paused && timerData?.activeTeam === teamKey
  );

  useEffect(() => {
    if (!shouldTick) return undefined;
    const tick = () => setNowMs(Date.now());
    const initId = setTimeout(tick, 0);
    const id = setInterval(tick, 500);
    return () => {
      clearTimeout(initId);
      clearInterval(id);
    };
  }, [shouldTick, timerData?.turnStartedAt]);

  const { t } = useLanguage();
  const { reserve, penalty, isTicking } = computeLiveTeamClock(
    timerData,
    teamKey,
    nowMs
  );

  return (
    <div className="team-times" aria-label={t("draft.teamClockAria", { team: teamKey === "team1" ? t("common.team1Default") : t("common.team2Default") })}>
      <div className={`time-box ${isTicking ? "is-ticking" : ""}`}>
        <div className="label">{t("draft.reserveLabel")}</div>
        <div className="value">{formatClock(reserve)}</div>
      </div>
      <div className={`time-box ${penalty > 0 ? "has-penalty" : ""}`}>
        <div className="label">{t("draft.overtimeLabel")}</div>
        <div className="value">{formatClock(penalty)}</div>
      </div>
    </div>
  );
});

const CharacterTile = memo(function CharacterTile({
  character,
  isPicked,
  isBanned,
  canPick,
  isStaged,
  isBanTurn,
  onSelect,
}) {
  const { t } = useLanguage();
  const rarity = Number(character.rarity) === 5 ? 5 : 4;
  const disabled = isPicked || isBanned || !canPick;

  return (
    <button
      type="button"
      className={`tile rarity-${rarity} ${
        isStaged ? `is-staged ${isBanTurn ? "is-ban-turn" : ""}` : ""
      } ${disabled ? "is-unavailable" : ""}`}
      disabled={disabled}
      title={`${character.characterName} (${rarity}★)`}
      onClick={() => onSelect(character)}
    >
      <img
        src={resolveAssetUrl(character.imageIcon)}
        alt={character.characterName}
        loading="lazy"
      />
      {isBanned ? (
        <span className="tile-status-tag">{t("draft.tileBanned")}</span>
      ) : isPicked ? (
        <span className="tile-status-tag picked">{t("draft.tilePicked")}</span>
      ) : null}
      <span className="tile-name">{character.characterName}</span>
    </button>
  );
});

export default function DraftPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t } = useLanguage();

  const roomID = (searchParams.get("room") || "").trim();
  const urlRoleCode = (searchParams.get("r") || "").trim();
  const urlToken = (searchParams.get("token") || "").trim();
  const [roleTokenHashes, setRoleTokenHashes] = useState(undefined);
  const [resolvedToken, setResolvedToken] = useState({ key: "", role: "spectator" });
  const [resolvedCode, setResolvedCode] = useState({ key: "", role: "spectator" });

  const team1Param = (searchParams.get("team1") || "").trim();
  const team2Param = (searchParams.get("team2") || "").trim();
  const [roomTeamNames, setRoomTeamNames] = useState({ team1: "", team2: "" });
  const [roomTeamMembers, setRoomTeamMembers] = useState({ team1: null, team2: null });

  const team1 =
    roomTeamNames.team1 ||
    (team1Param && team1Param !== "null" ? team1Param : "") ||
    t("common.team1Default");
  const team2 =
    roomTeamNames.team2 ||
    (team2Param && team2Param !== "null" ? team2Param : "") ||
    t("common.team2Default");

  const { user: discordUser } = useDiscordAuth();
  const [sheetTeams, setSheetTeams] = useState(() => getCachedTournamentTeams());

  useEffect(() => {
    let cancelled = false;
    fetchTournamentTeams().then((teams) => {
      if (!cancelled && Array.isArray(teams) && teams.length > 0) {
        setSheetTeams(teams);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const [roomPasswordHash, setRoomPasswordHash] = useState(undefined);
  const [roomLegacyPassword, setRoomLegacyPassword] = useState(undefined);
  const [creatorDiscordId, setCreatorDiscordId] = useState(undefined);
  const [allowedDiscordIds, setAllowedDiscordIds] = useState(undefined);
  const [officialHostsMap, setOfficialHostsMap] = useState(null);
  const [roomAuthInput, setRoomAuthInput] = useState("");
  const [roomAuthError, setRoomAuthError] = useState("");
  const [roomUnlockedVersion, setRoomUnlockedVersion] = useState(0);

  const hasControlParam = Boolean(urlToken || urlRoleCode);
  const tokenResolutionKey =
    urlToken && roleTokenHashes
      ? `${roomID}:${urlToken}:${roleTokenHashes.host || ""}:${
          roleTokenHashes.team1 || ""
        }:${roleTokenHashes.team2 || ""}:${roleTokenHashes.sidesSwapped ? "1" : "0"}`
      : "";
  const codeResolutionKey = !urlToken && urlRoleCode ? `${roomID}:${urlRoleCode}` : "";

  const isRoleResolved =
    !roomID || !hasControlParam
      ? true
      : urlToken
      ? roleTokenHashes !== undefined &&
        (roleTokenHashes === null || resolvedToken.key === tokenResolutionKey)
      : resolvedCode.key === codeResolutionKey;

  const requestedRole = !isRoleResolved
    ? "spectator"
    : urlToken
    ? roleTokenHashes
      ? resolvedToken.role
      : "spectator"
    : urlRoleCode
    ? resolvedCode.role
    : "spectator";

  const isRoomSecurityLoaded =
    roomPasswordHash !== undefined &&
    roomLegacyPassword !== undefined &&
    creatorDiscordId !== undefined &&
    allowedDiscordIds !== undefined &&
    roomTeamMembers.team1 !== null &&
    roomTeamMembers.team2 !== null;

  const expectedRoomSecret = (roomPasswordHash || "") || (roomLegacyPassword || "");
  const roomMatchContext = useMemo(
    () => ({
      team1Name: team1,
      team2Name: team2,
      team1Members: roomTeamMembers.team1 || [],
      team2Members: roomTeamMembers.team2 || [],
      creatorDiscordId: creatorDiscordId || "",
      allowedDiscordIds: allowedDiscordIds || null,
    }),
    [team1, team2, roomTeamMembers, creatorDiscordId, allowedDiscordIds]
  );

  const isDiscordAllowed = isDiscordUserAllowedInRoom(
    discordUser,
    roomMatchContext,
    sheetTeams
  );

  const directRoleAccess = getAllowedRoomRoles(
    discordUser,
    roomMatchContext,
    sheetTeams,
    officialHostsMap
  );
  const isRolePermittedForUrl =
    Boolean(urlToken) ||
    Boolean(expectedRoomSecret) ||
    directRoleAccess.allowedRoles.has(requestedRole);

  // Reference roomUnlockedVersion so React re-evaluates sessionStorage auth after unlock
  void roomUnlockedVersion;

  const isPasswordBypassedOrUnlocked =
    !expectedRoomSecret ||
    isDiscordAllowed ||
    isRoomSessionAuthorized(roomID, expectedRoomSecret, discordUser?.id);

  const isGateCheckPending =
    Boolean(roomID) &&
    hasControlParam &&
    (!isRoleResolved ||
      (requestedRole !== "spectator" &&
        Boolean(discordUser?.id) &&
        !isRoomSecurityLoaded));

  const requiresDiscordLogin =
    Boolean(roomID) &&
    isRoleResolved &&
    requestedRole !== "spectator" &&
    !discordUser?.id;

  const isRoomAuthorized =
    requestedRole === "spectator" ||
    (!isGateCheckPending &&
      Boolean(discordUser?.id) &&
      isRolePermittedForUrl &&
      isPasswordBypassedOrUnlocked);

  const role = isRoomAuthorized ? requestedRole : "spectator";
  const isAdmin = role === "host";

  const [banMode, setBanMode] = useState("global");
  const [bossPick, setBossPick] = useState([]);
  const [bannedCharacters, setBannedCharacters] = useState([]);
  const [teamBans, setTeamBans] = useState({ team1: [], team2: [] });
  const [draft, setDraft] = useState([]);
  const [isDraftHydrated, setIsDraftHydrated] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [timerData, setTimerData] = useState(null);
  const [lineupTimer, setLineupTimer] = useState(null);
  const [matchResult, setMatchResult] = useState(DEFAULT_MATCH_RESULT);
  const [rawLineup, setRawLineup] = useState(DEFAULT_LINEUP);
  const [rawLineupPrivate, setRawLineupPrivate] = useState(DEFAULT_LINEUP_PRIVATE);
  const [lineupCommitted, setLineupCommitted] = useState(DEFAULT_LINEUP_COMMITTED);
  const [lineupFirstLockTeam, setLineupFirstLockTeam] = useState(null);
  const [hostShowcaseMode, setHostShowcaseMode] = useState(false);
  const [teamPeekBanPick, setTeamPeekBanPick] = useState(false);
  const initialView = (searchParams.get("view") || "").trim().toLowerCase();
  const [spectatorViewScreen, setSpectatorViewScreen] = useState(
    initialView === "lineup" ? "lineup" : null
  );
  const [roomCreatedAt, setRoomCreatedAt] = useState(null);
  const videoCacheRef = useRef(new Map());
  const [preloadedVideoUrls, setPreloadedVideoUrls] = useState({});
  const [failedVideoUrls, setFailedVideoUrls] = useState({});

  const [characters, setCharacters] = useState([]);
  const [lightcones, setLightcones] = useState([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isRefreshingData, setIsRefreshingData] = useState(false);
  const [usingFallbackData, setUsingFallbackData] = useState(false);

  const [search, setSearch] = useState("");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [elementFilter, setElementFilter] = useState("all");
  const [pathFilter, setPathFilter] = useState("all");
  const [hideUnavailable, setHideUnavailable] = useState(false);
  const [sortBy, setSortBy] = useState("name");

  const [stagedChar, setStagedChar] = useState(null);
  const [remoteStagedPick, setRemoteStagedPick] = useState(null);

  const [showBossModal, setShowBossModal] = useState(false);
  const [showBanModeModal, setShowBanModeModal] = useState(false);
  const [showBanModal, setShowBanModal] = useState(false);
  const [banSearch, setBanSearch] = useState("");
  const [showLCModal, setShowLCModal] = useState(false);
  const [lcSearch, setLcSearch] = useState("");
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [selectedLC, setSelectedLC] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null); // "reset" | "close" | null
  const [gachaModalTab, setGachaModalTab] = useState(null); // "ban" | "boss" | "team" | null
  const [showWinRate, setShowWinRate] = useState(true);
  const [archivedMatches, setArchivedMatches] = useState({});
  const [activeFinalizedRooms, setActiveFinalizedRooms] = useState({});

  const nextPickIndex = draft.length;
  const isDraftComplete = nextPickIndex >= DRAFT_ORDER.length;
  const currentTurn = isDraftComplete ? null : DRAFT_ORDER[nextPickIndex];
  const isCurrentTurnBan = !isDraftComplete && BAN_SLOTS_SET.has(nextPickIndex);
  const isClockEligible = nextPickIndex >= CLOCK_START_INDEX && !isDraftComplete;

  useEffect(() => {
    const unsubHistory = onValue(
      ref(db, "matchHistory"),
      (snap) => setArchivedMatches(snap.val() || {}),
      () => {}
    );
    const unsubRooms = onValue(
      ref(db, "rooms"),
      (snap) => {
        const val = snap.val() || {};
        const finalized = {};
        Object.entries(val).forEach(([id, data]) => {
          if (data?.matchResult?.isFinalized) {
            finalized[id] = data;
          }
        });
        setActiveFinalizedRooms(finalized);
      },
      () => {}
    );
    return () => {
      unsubHistory();
      unsubRooms();
    };
  }, []);

  const charWinRateMap = useMemo(
    () => computeCharacterWinRates(archivedMatches, activeFinalizedRooms),
    [archivedMatches, activeFinalizedRooms]
  );

  const isTeamRole = role === "team1" || role === "team2";
  const effectiveSpectatorScreen =
    spectatorViewScreen ?? (hostShowcaseMode ? "lineup" : "ban-pick");
  const activeScreen = !isDraftComplete
    ? "ban-pick"
    : isTeamRole
    ? teamPeekBanPick
      ? "ban-pick"
      : "lineup"
    : isAdmin
    ? hostShowcaseMode
      ? "lineup"
      : "ban-pick"
    : effectiveSpectatorScreen;

  const bothLineupsCommitted = Boolean(lineupCommitted?.team1 && lineupCommitted?.team2);

  const isTeamLineupRevealed = useCallback(
    (teamKey) => {
      if (bothLineupsCommitted) return true;
      if (lineupFirstLockTeam && teamKey === lineupFirstLockTeam) {
        return Boolean(lineupCommitted?.[teamKey]);
      }
      return false;
    },
    [bothLineupsCommitted, lineupFirstLockTeam, lineupCommitted]
  );

  const lineup = useMemo(() => {
    const publicT1 = sanitizeTeamLineup(rawLineup.team1, TEAM1_PICK_SET, draft.length);
    const publicT2 = sanitizeTeamLineup(rawLineup.team2, TEAM2_PICK_SET, draft.length);
    const privT1 = sanitizeTeamLineup(
      rawLineupPrivate.team1,
      TEAM1_PICK_SET,
      draft.length
    );
    const privT2 = sanitizeTeamLineup(
      rawLineupPrivate.team2,
      TEAM2_PICK_SET,
      draft.length
    );


    const resolveTeamLineup = (teamKey, pub, priv) => {
      if (isTeamLineupRevealed(teamKey)) return pub;
      if (role === teamKey) return priv;
      return { node1: [], node2: [] };
    };

    return {
      team1: resolveTeamLineup("team1", publicT1, privT1),
      team2: resolveTeamLineup("team2", publicT2, privT2),
    };
  }, [rawLineup, rawLineupPrivate, isTeamLineupRevealed, role, draft.length]);

  const lineupDraft = useMemo(() => {

    return draft.map((char, idx) => {
      if (!char) return char;
      const ownerTeam = TEAM1_PICK_SET.has(idx)
        ? "team1"
        : TEAM2_PICK_SET.has(idx)
        ? "team2"
        : null;
      if (!ownerTeam) return char;
      if (isTeamLineupRevealed(ownerTeam)) return char;
      if (role === ownerTeam) {
        const gear = rawLineupPrivate[ownerTeam]?.slotGear?.[idx];
        if (!gear) return char;
        if (gear.hasLightCone === false) {
          return {
            ...char,
            eidolon: gear.eidolon || char.eidolon || "E0",
            lightCone: null,
            lightConeImage: null,
            superimposition: null,
          };
        }
        return { ...char, ...gear };
      }
      return char;
    });
  }, [draft, rawLineupPrivate, isTeamLineupRevealed, role]);

  const canEditTeamLineup = useCallback(
    (teamKey) => {
      if (!roomID || isLocked) return false;
      if (isAdmin) return true;
      if (role !== teamKey) return false;
      return !lineupCommitted[teamKey];
    },
    [roomID, isLocked, isAdmin, role, lineupCommitted]
  );

  const viewerTeam =
    role === "team1" ? "team1" : role === "team2" ? "team2" : currentTurn || "team1";

  const canPick =
    Boolean(roomID) &&
    !isLocked &&
    !isDraftComplete &&
    !timerData?.paused &&
    (isAdmin ||
      (role === "team1" && currentTurn === "team1") ||
      (role === "team2" && currentTurn === "team2"));

  const canEditSlot = useCallback(
    (index) => {
      if (!roomID || isLocked) return false;
      if (role === "team1") return TEAM1_SLOT_INDICES.has(index);
      if (role === "team2") return TEAM2_SLOT_INDICES.has(index);
      return false;
    },
    [roomID, isLocked, role]
  );

  // Dynamic page title for Caster / Browser tabs
  useEffect(() => {
    document.title = roomID
      ? t("draft.docTitleMatch", { t1: team1, t2: team2 })
      : t("draft.docTitleDefault");
  }, [team1, team2, roomID, t]);

  // Load Google Sheets balance data with RAM + 10-min TTL cache & static catalog base
  const loadBalanceData = useCallback((signal, forceRefresh = false) => {
    return loadBalanceSheet({
      signal,
      forceRefresh,
      onLoadingChange: setIsLoadingData,
      onRefreshingChange: setIsRefreshingData,
      onData: ({ characters: nextChars, lightcones: nextLcs, usingFallback }) => {
        setCharacters(nextChars);
        setLightcones(nextLcs);
        setUsingFallbackData(usingFallback);
      },
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadBalanceData(controller.signal);
    return () => controller.abort();
  }, [loadBalanceData]);

  // Subscribe to Firebase room data safely (only when roomID is non-empty)
  useEffect(() => {
    if (!roomID) return undefined;

    const roomMetaUnsubs = [
      onValue(ref(db, `rooms/${roomID}/team1Name`), (snap) => {
        const val = snap.val();
        if (val) setRoomTeamNames((prev) => ({ ...prev, team1: String(val) }));
      }),
      onValue(ref(db, `rooms/${roomID}/team2Name`), (snap) => {
        const val = snap.val();
        if (val) setRoomTeamNames((prev) => ({ ...prev, team2: String(val) }));
      }),
      onValue(ref(db, `rooms/${roomID}/team1Members`), (snap) => {
        const val = snap.val();
        setRoomTeamMembers((prev) => ({
          ...prev,
          team1: Array.isArray(val) ? val : [],
        }));
      }),
      onValue(ref(db, `rooms/${roomID}/team2Members`), (snap) => {
        const val = snap.val();
        setRoomTeamMembers((prev) => ({
          ...prev,
          team2: Array.isArray(val) ? val : [],
        }));
      }),
      onValue(ref(db, `rooms/${roomID}/createdAt`), (snap) => {
        const val = snap.val();
        setRoomCreatedAt(val ? Number(val) : null);
      }),
      onValue(ref(db, `rooms/${roomID}/passwordHash`), (snap) => {
        const val = snap.val();
        setRoomPasswordHash(val ? String(val) : "");
      }),
      onValue(ref(db, `rooms/${roomID}/password`), (snap) => {
        const val = snap.val();
        setRoomLegacyPassword(val ? String(val) : "");
      }),
      onValue(ref(db, `rooms/${roomID}/roleTokenHashes`), (snap) => {
        const val = snap.val();
        setRoleTokenHashes(val && typeof val === "object" ? val : null);
      }),
      onValue(ref(db, `rooms/${roomID}/creatorDiscordId`), (snap) => {
        const val = snap.val();
        setCreatorDiscordId(val ? String(val) : "");
      }),
      onValue(ref(db, `rooms/${roomID}/allowedDiscordIds`), (snap) => {
        const val = snap.val();
        setAllowedDiscordIds(val && typeof val === "object" ? val : null);
      }),
      onValue(ref(db, "config/officialHosts"), (snap) => {
        const val = snap.val();
        setOfficialHostsMap(val && typeof val === "object" ? val : null);
      }),
      onValue(ref(db, `rooms/${roomID}/draft`), (snap) => {
        setDraft(snap.val() || []);
        setIsDraftHydrated(true);
      }),
      onValue(ref(db, `rooms/${roomID}/bans`), (snap) => {
        setBannedCharacters(snap.val() || []);
      }),
      onValue(ref(db, `rooms/${roomID}/bossPick`), (snap) => {
        setBossPick(snap.val() || []);
      }),
      onValue(ref(db, `rooms/${roomID}/banMode`), (snap) => {
        const val = snap.val();
        setBanMode(val || "global");
      }),
      onValue(ref(db, `rooms/${roomID}/teamBans`), (snap) => {
        const data = snap.val();
        if (data) {
          setTeamBans({
            team1: data.team1 || [],
            team2: data.team2 || [],
          });
        } else {
          setTeamBans({ team1: [], team2: [] });
        }
      }),
      onValue(ref(db, `rooms/${roomID}/locked`), (snap) => {
        const val = snap.val();
        setIsLocked(Boolean(val));
      }),
      onValue(ref(db, `rooms/${roomID}/timer`), (snap) => {
        const val = snap.val();
        if (val) {
          setTimerData(val);
        } else {
          setTimerData({
            activeTeam: "team1",
            paused: false,
            turnStartedAt: null,
            team1: { reserve: 600, penalty: 0 },
            team2: { reserve: 600, penalty: 0 },
          });
        }
      }),
      onValue(ref(db, `rooms/${roomID}/lineupTimer`), (snap) => {
        const val = snap.val();
        setLineupTimer(val && typeof val === "object" ? val : null);
      }),
      onValue(ref(db, `rooms/${roomID}/matchResult`), (snap) => {
        const val = snap.val();
        if (val) {
          setMatchResult({
            team1: {
              firstHalf: Number(val.team1?.firstHalf ?? 0),
              secondHalf: Number(val.team1?.secondHalf ?? 0),
              deaths: Number(val.team1?.deaths ?? 0),
              penalty: Number(val.team1?.penalty ?? 0),
            },
            team2: {
              firstHalf: Number(val.team2?.firstHalf ?? 0),
              secondHalf: Number(val.team2?.secondHalf ?? 0),
              deaths: Number(val.team2?.deaths ?? 0),
              penalty: Number(val.team2?.penalty ?? 0),
            },
            isFinalized: Boolean(val.isFinalized),
          });
        } else {
          setMatchResult(DEFAULT_MATCH_RESULT);
        }
      }),
      onValue(ref(db, `rooms/${roomID}/lineup`), (snap) => {
        const val = snap.val();
        if (val) {
          setRawLineup({
            team1: {
              node1: Array.isArray(val.team1?.node1) ? val.team1.node1 : [],
              node2: Array.isArray(val.team1?.node2) ? val.team1.node2 : [],
            },
            team2: {
              node1: Array.isArray(val.team2?.node1) ? val.team2.node1 : [],
              node2: Array.isArray(val.team2?.node2) ? val.team2.node2 : [],
            },
          });
        } else {
          setRawLineup(DEFAULT_LINEUP);
        }
      }),
      onValue(ref(db, `rooms/${roomID}/hostShowcaseMode`), (snap) => {
        setHostShowcaseMode(Boolean(snap.val()));
      }),
      onValue(ref(db, `rooms/${roomID}/lineupPrivate`), (snap) => {
        const val = snap.val();
        if (val && typeof val === "object") {
          setRawLineupPrivate({
            team1: {
              node1: Array.isArray(val.team1?.node1) ? val.team1.node1 : [],
              node2: Array.isArray(val.team1?.node2) ? val.team1.node2 : [],
              slotGear:
                val.team1?.slotGear && typeof val.team1.slotGear === "object"
                  ? val.team1.slotGear
                  : {},
            },
            team2: {
              node1: Array.isArray(val.team2?.node1) ? val.team2.node1 : [],
              node2: Array.isArray(val.team2?.node2) ? val.team2.node2 : [],
              slotGear:
                val.team2?.slotGear && typeof val.team2.slotGear === "object"
                  ? val.team2.slotGear
                  : {},
            },
          });
        } else {
          setRawLineupPrivate(DEFAULT_LINEUP_PRIVATE);
        }
      }),
      onValue(ref(db, `rooms/${roomID}/lineupCommitted`), (snap) => {
        const val = snap.val();
        if (val && typeof val === "object") {
          setLineupCommitted({
            team1: Boolean(val.team1),
            team2: Boolean(val.team2),
          });
        } else {
          setLineupCommitted(DEFAULT_LINEUP_COMMITTED);
        }
      }),
      onValue(ref(db, `rooms/${roomID}/lineupFirstLockTeam`), (snap) => {
        const val = snap.val();
        setLineupFirstLockTeam(val === "team1" || val === "team2" ? val : null);
      }),
      onValue(ref(db, `rooms/${roomID}/stagedPick`), (snap) => {
        const val = snap.val();
        setRemoteStagedPick(val && typeof val === "object" ? val : null);
      }),
    ];

    return () => {
      roomMetaUnsubs.forEach((unsub) => {
        if (typeof unsub === "function") unsub();
      });
    };
  }, [roomID, isAdmin]);

  useEffect(() => {
    let cancelled = false;
    if (!roomID || !urlToken || !roleTokenHashes || !tokenResolutionKey) {
      return undefined;
    }
    resolveRoleFromToken(roomID, urlToken, roleTokenHashes).then((resolved) => {
      if (!cancelled) {
        setResolvedToken({ key: tokenResolutionKey, role: resolved });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [roomID, urlToken, roleTokenHashes, tokenResolutionKey]);

  useEffect(() => {
    let cancelled = false;
    if (!roomID || urlToken || !urlRoleCode || !codeResolutionKey) {
      return undefined;
    }
    decodeRoleParam(roomID, urlRoleCode).then((resolved) => {
      if (!cancelled) {
        setResolvedCode({ key: codeResolutionKey, role: resolved });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [roomID, urlToken, urlRoleCode, codeResolutionKey]);

  useEffect(() => {
    if (!roomID || !roomCreatedAt || !discordUser?.id || !isRoomAuthorized || role === "spectator") {
      return;
    }
    update(ref(db, `rooms/${roomID}/participants/${discordUser.id}`), {
      id: discordUser.id,
      displayName: discordUser.displayName,
      username: discordUser.username,
      avatarUrl: discordUser.avatarUrl,
      role,
      lastSeen: Date.now(),
    }).catch(() => {});
  }, [roomID, roomCreatedAt, discordUser, isRoomAuthorized, role]);

  // Fallback to matchHistory when viewing a closed archived match as spectator
  useEffect(() => {
    if (!roomID || role !== "spectator" || !isDraftHydrated || draft.length > 0) {
      return undefined;
    }

    const unsub = onValue(ref(db, `matchHistory/${roomID}`), (snap) => {
      const val = snap.val();
      if (!val) return;
      if (val.team1Name || val.team2Name) {
        setRoomTeamNames((prev) => ({
          team1: val.team1Name ? String(val.team1Name) : prev.team1,
          team2: val.team2Name ? String(val.team2Name) : prev.team2,
        }));
      }
      if (Array.isArray(val.draft) && val.draft.length > 0) {
        setDraft(val.draft);
      }
      if (Array.isArray(val.bans)) setBannedCharacters(val.bans);
      if (Array.isArray(val.bossPick)) setBossPick(val.bossPick);
      if (val.banMode) setBanMode(val.banMode);
      if (val.teamBans) {
        setTeamBans({
          team1: val.teamBans.team1 || [],
          team2: val.teamBans.team2 || [],
        });
      }
      if (val.lineup) {
        setRawLineup({
          team1: {
            node1: Array.isArray(val.lineup.team1?.node1) ? val.lineup.team1.node1 : [],
            node2: Array.isArray(val.lineup.team1?.node2) ? val.lineup.team1.node2 : [],
          },
          team2: {
            node1: Array.isArray(val.lineup.team2?.node1) ? val.lineup.team2.node1 : [],
            node2: Array.isArray(val.lineup.team2?.node2) ? val.lineup.team2.node2 : [],
          },
        });
        setLineupCommitted({ team1: true, team2: true });
        setSpectatorViewScreen((prev) => prev ?? "lineup");
      }
      if (val.matchResult) {
        setMatchResult({
          team1: {
            firstHalf: Number(val.matchResult.team1?.firstHalf ?? 0),
            secondHalf: Number(val.matchResult.team1?.secondHalf ?? 0),
            deaths: Number(val.matchResult.team1?.deaths ?? 0),
            penalty: Number(val.matchResult.team1?.penalty ?? 0),
          },
          team2: {
            firstHalf: Number(val.matchResult.team2?.firstHalf ?? 0),
            secondHalf: Number(val.matchResult.team2?.secondHalf ?? 0),
            deaths: Number(val.matchResult.team2?.deaths ?? 0),
            penalty: Number(val.matchResult.team2?.penalty ?? 0),
          },
          isFinalized: Boolean(val.matchResult.isFinalized),
        });
      }
      setIsLocked(true);
    });

    return () => unsub();
  }, [roomID, role, isDraftHydrated, draft.length]);

  // Background-preload .webm videos as characters are picked; abort/revoke on undo or room reset
  useEffect(() => {
    const cache = videoCacheRef.current;
    const neededUrls = new Set();

    if (isRoomAuthorized) {
      draft.forEach((char, idx) => {
        if (!char || BAN_SLOTS_SET.has(idx)) return;
        const url = getCharacterVideoUrl(char);
        if (url) neededUrls.add(url);
      });
    }

    // Revoke & abort videos removed by Undo or Reset
    let removedAny = false;
    for (const [url, entry] of cache.entries()) {
      if (!neededUrls.has(url)) {
        entry.controller.abort();
        if (entry.blobUrl) {
          URL.revokeObjectURL(entry.blobUrl);
        }
        cache.delete(url);
        removedAny = true;
      }
    }
    if (removedAny) {
      setPreloadedVideoUrls((prev) => {
        let changed = false;
        const next = {};
        for (const [u, b] of Object.entries(prev)) {
          if (neededUrls.has(u)) next[u] = b;
          else changed = true;
        }
        return changed ? next : prev;
      });
      setFailedVideoUrls((prev) => {
        let changed = false;
        const next = {};
        for (const [u, v] of Object.entries(prev)) {
          if (neededUrls.has(u)) next[u] = v;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }

    // Start background fetch for newly picked characters
    for (const url of neededUrls) {
      if (cache.has(url)) continue;
      const controller = new AbortController();
      const entry = { controller, blobUrl: null, status: "loading" };
      cache.set(url, entry);

      fetch(url, { signal: controller.signal })
        .then(async (res) => {
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          if (!res.ok || (ct && !ct.startsWith("video/"))) {
            throw new Error("Not a video asset");
          }
          const blob = await res.blob();
          if (controller.signal.aborted || cache.get(url) !== entry) return;
          const blobUrl = URL.createObjectURL(blob);
          entry.blobUrl = blobUrl;
          entry.status = "ready";
          setPreloadedVideoUrls((prev) => ({ ...prev, [url]: blobUrl }));
        })
        .catch((err) => {
          if (err?.name === "AbortError" || controller.signal.aborted) return;
          if (cache.get(url) === entry) {
            entry.status = "error";
            setFailedVideoUrls((prev) => ({ ...prev, [url]: true }));
          }
        });
    }
  }, [draft, isRoomAuthorized]);

  // Clean up all cached Blob URLs when leaving DraftPage
  useEffect(() => {
    const cache = videoCacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        entry.controller.abort();
        if (entry.blobUrl) {
          URL.revokeObjectURL(entry.blobUrl);
        }
      }
      cache.clear();
    };
  }, []);

  const resolvePreloadedVideoUrl = useCallback(
    (char) => {
      const raw = getCharacterVideoUrl(char);
      if (!raw || failedVideoUrls[raw]) return "";
      return preloadedVideoUrls[raw] || raw;
    },
    [preloadedVideoUrls, failedVideoUrls]
  );

  // Upgrade legacy timer state (without turnStartedAt) once when clock becomes eligible
  useEffect(() => {
    if (!roomID || !isAdmin || !timerData) return;
    if (isClockEligible && !isLocked && !timerData.paused && !timerData.turnStartedAt) {
      set(ref(db, `rooms/${roomID}/timer`), {
        ...timerData,
        activeTeam: currentTurn || timerData.activeTeam || "team1",
        paused: false,
        turnStartedAt: Date.now(),
      });
    }
  }, [roomID, isAdmin, timerData, isClockEligible, isLocked, currentTurn]);

  // Fast O(1) lookup sets
  const pickedSet = useMemo(
    () => new Set(draft.map((c) => c?.characterName).filter(Boolean)),
    [draft]
  );
  const draftBanSet = useMemo(() => {
    const setObj = new Set();
    draft.forEach((c, idx) => {
      if (c?.characterName && BAN_SLOTS_SET.has(idx)) {
        setObj.add(c.characterName);
      }
    });
    return setObj;
  }, [draft]);
  const draftPickSet = useMemo(() => {
    const setObj = new Set();
    draft.forEach((c, idx) => {
      if (c?.characterName && !BAN_SLOTS_SET.has(idx)) {
        setObj.add(c.characterName);
      }
    });
    return setObj;
  }, [draft]);
  const globalBanSet = useMemo(
    () => new Set(bannedCharacters.map((c) => c?.characterName).filter(Boolean)),
    [bannedCharacters]
  );
  const team1BanSet = useMemo(
    () => new Set((teamBans.team1 || []).map((c) => c?.characterName).filter(Boolean)),
    [teamBans.team1]
  );
  const team2BanSet = useMemo(
    () => new Set((teamBans.team2 || []).map((c) => c?.characterName).filter(Boolean)),
    [teamBans.team2]
  );

  const isCharBannedForCurrentTurn = useCallback(
    (charName) => {
      if (banMode === "global" && globalBanSet.has(charName)) return true;
      if (banMode === "team" && !isCurrentTurnBan) {
        return currentTurn === "team1"
          ? team1BanSet.has(charName)
          : team2BanSet.has(charName);
      }
      return false;
    },
    [globalBanSet, isCurrentTurnBan, banMode, currentTurn, team1BanSet, team2BanSet]
  );

  // Clear staged character whenever turn changes, draft locks, or character becomes invalid
  useEffect(() => {
    if (!stagedChar) return;
    if (
      !canPick ||
      pickedSet.has(stagedChar.characterName) ||
      isCharBannedForCurrentTurn(stagedChar.characterName)
    ) {
      setStagedChar(null);
    }
  }, [stagedChar, canPick, pickedSet, isCharBannedForCurrentTurn, nextPickIndex]);

  // Global Escape shortcut for modals & staged character
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Escape" || gachaModalTab) return;
      if (confirmDialog) {
        setConfirmDialog(null);
      } else if (showLCModal) {
        setShowLCModal(false);
      } else if (showBanModal) {
        setShowBanModal(false);
      } else if (showBossModal) {
        setShowBossModal(false);
      } else if (showBanModeModal) {
        setShowBanModeModal(false);
      } else if (stagedChar) {
        setStagedChar(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    confirmDialog,
    showLCModal,
    showBanModal,
    showBossModal,
    showBanModeModal,
    stagedChar,
    gachaModalTab,
  ]);

  const saveDraft = useCallback(
    (newDraft) => {
      if (!roomID) return;
      set(ref(db, `rooms/${roomID}/draft`), newDraft);
    },
    [roomID]
  );

  const commitCharacterPick = useCallback(
    (character) => {
      if (!roomID || !character || !canPick) return;
      if (draft.length >= DRAFT_ORDER.length) return;
      if (pickedSet.has(character.characterName)) return;
      if (isCharBannedForCurrentTurn(character.characterName)) return;

      const picked = {
        characterName: character.characterName,
        imageFull: character.imageFull,
        rarity: Number(character.rarity) || 4,
        pointE0: Number(character.E0 ?? 0),
        pointE1: Number(character.E1 ?? 0),
        pointE2: Number(character.E2 ?? 0),
        pointE3: Number(character.E3 ?? 0),
        pointE4: Number(character.E4 ?? 0),
        pointE5: Number(character.E5 ?? 0),
        pointE6: Number(character.E6 ?? 0),
        eidolon: "E0",
      };

      const newDraft = [...draft, picked];
      const newLen = newDraft.length;
      const now = Date.now();
      const settled = settleTimerSnapshot(timerData, now);

      saveDraft(newDraft);
      setStagedChar(null);
      remove(ref(db, `rooms/${roomID}/stagedPick`)).catch(() => {});

      if (newLen >= DRAFT_ORDER.length) {
        set(ref(db, `rooms/${roomID}/timer`), {
          ...settled,
          activeTeam: DRAFT_ORDER[DRAFT_ORDER.length - 1],
          paused: false,
          turnStartedAt: null,
        });
        set(ref(db, `rooms/${roomID}/hostShowcaseMode`), true);
        set(ref(db, `rooms/${roomID}/lineupTimer`), {
          remaining: LINEUP_TIMER_SECONDS,
          paused: false,
          startedAt: now,
        });
      } else {
        const nextTeam = DRAFT_ORDER[newLen];
        const nextClockRuns =
          newLen >= CLOCK_START_INDEX && !isLocked && !settled.paused;
        set(ref(db, `rooms/${roomID}/timer`), {
          ...settled,
          activeTeam: nextTeam,
          turnStartedAt: nextClockRuns ? now : null,
        });
      }
    },
    [
      roomID,
      canPick,
      draft,
      pickedSet,
      isCharBannedForCurrentTurn,
      timerData,
      saveDraft,
      isLocked,
    ]
  );

  const handleStageCharacter = useCallback(
    (character) => {
      if (!canPick) return;
      setStagedChar((prev) => {
        const next = prev?.characterName === character.characterName ? null : character;
        if (roomID) {
          if (next) {
            set(ref(db, `rooms/${roomID}/stagedPick`), {
              characterName: next.characterName,
              imageIcon: next.imageIcon || "",
              imageFull: next.imageFull || "",
              rarity: Number(next.rarity) === 5 ? 5 : 4,
              team: currentTurn,
              isBan: isCurrentTurnBan,
              turnIndex: nextPickIndex,
            }).catch(() => {});
          } else {
            remove(ref(db, `rooms/${roomID}/stagedPick`)).catch(() => {});
          }
        }
        return next;
      });
    },
    [canPick, roomID, currentTurn, isCurrentTurnBan, nextPickIndex]
  );

  useEffect(() => {
    if (!roomID || !canPick) return;
    if (!stagedChar) {
      remove(ref(db, `rooms/${roomID}/stagedPick`)).catch(() => {});
    }
  }, [roomID, canPick, stagedChar]);

  const togglePauseClock = () => {
    if (!isAdmin || !roomID || !timerData) return;
    const now = Date.now();
    const settled = settleTimerSnapshot(timerData, now);
    const nextPaused = !settled.paused;
    set(ref(db, `rooms/${roomID}/timer`), {
      ...settled,
      activeTeam: currentTurn || settled.activeTeam,
      paused: nextPaused,
      turnStartedAt: !nextPaused && isClockEligible && !isLocked ? now : null,
    });
  };

  const toggleLock = () => {
    if (!isAdmin || !roomID) return;
    const nextLocked = !isLocked;
    set(ref(db, `rooms/${roomID}/locked`), nextLocked);
    if (timerData) {
      const now = Date.now();
      const settled = settleTimerSnapshot(timerData, now);
      set(ref(db, `rooms/${roomID}/timer`), {
        ...settled,
        activeTeam: currentTurn || settled.activeTeam,
        turnStartedAt: !nextLocked && !settled.paused && isClockEligible ? now : null,
      });
    }
  };

  const updateTeamLineup = useCallback(
    (teamKey, nextTeamLineup) => {
      if (!roomID || !canEditTeamLineup(teamKey)) return;
      const sanitized = sanitizeTeamLineup(
        nextTeamLineup,
        teamKey === "team1" ? TEAM1_PICK_SET : TEAM2_PICK_SET,
        draft.length
      );
      if (role === teamKey && !lineupCommitted[teamKey]) {
        update(ref(db, `rooms/${roomID}/lineupPrivate/${teamKey}`), sanitized);
      } else {
        set(ref(db, `rooms/${roomID}/lineup/${teamKey}`), sanitized);
      }
    },
    [roomID, canEditTeamLineup, draft.length, role, lineupCommitted]
  );

  const commitTeamLineup = useCallback(
    (teamKey) => {
      if (!roomID || isLocked) return;
      if (!isAdmin && role !== teamKey) return;

      const otherKey = teamKey === "team1" ? "team2" : "team1";
      const willBothBeCommitted = Boolean(lineupCommitted?.[otherKey]);

      if (!willBothBeCommitted) {
        if (lineupFirstLockTeam && teamKey === lineupFirstLockTeam) {
          const pickSet = teamKey === "team1" ? TEAM1_PICK_SET : TEAM2_PICK_SET;
          const privTeam = rawLineupPrivate[teamKey] || { node1: [], node2: [], slotGear: {} };
          const sanitizedTeam = sanitizeTeamLineup(privTeam, pickSet, draft.length);
          const newDraft = [...draft];
          const slotGear = privTeam?.slotGear || {};
          Object.entries(slotGear).forEach(([idxStr, gear]) => {
            const idx = Number(idxStr);
            if (!pickSet.has(idx) || !newDraft[idx] || !gear) return;
            const removed = gear.hasLightCone === false;
            newDraft[idx] = {
              ...newDraft[idx],
              eidolon: gear.eidolon || newDraft[idx].eidolon || "E0",
              lightCone: removed
                ? null
                : gear.lightCone !== undefined
                ? gear.lightCone
                : newDraft[idx].lightCone ?? null,
              lightConeImage: removed
                ? null
                : gear.lightConeImage !== undefined
                ? gear.lightConeImage
                : newDraft[idx].lightConeImage ?? null,
              superimposition: removed
                ? null
                : gear.superimposition !== undefined
                ? gear.superimposition
                : newDraft[idx].superimposition ?? null,
            };
          });
          saveDraft(newDraft);
          update(ref(db, `rooms/${roomID}`), {
            [`lineup/${teamKey}`]: sanitizedTeam,
            [`lineupCommitted/${teamKey}`]: true,
          });
          return;
        }
        set(ref(db, `rooms/${roomID}/lineupCommitted/${teamKey}`), true);
        return;
      }

      const applyTeamGearToDraft = (draftList, privObj, pickSet) => {
        const slotGear = privObj?.slotGear || {};
        Object.entries(slotGear).forEach(([idxStr, gear]) => {
          const idx = Number(idxStr);
          if (!pickSet.has(idx) || !draftList[idx] || !gear) return;
          const removed = gear.hasLightCone === false;
          draftList[idx] = {
            ...draftList[idx],
            eidolon: gear.eidolon || draftList[idx].eidolon || "E0",
            lightCone: removed
              ? null
              : gear.lightCone !== undefined
              ? gear.lightCone
              : draftList[idx].lightCone ?? null,
            lightConeImage: removed
              ? null
              : gear.lightConeImage !== undefined
              ? gear.lightConeImage
              : draftList[idx].lightConeImage ?? null,
            superimposition: removed
              ? null
              : gear.superimposition !== undefined
              ? gear.superimposition
              : draftList[idx].superimposition ?? null,
          };
        });
      };

      const privT1 = rawLineupPrivate.team1 || { node1: [], node2: [], slotGear: {} };
      const privT2 = rawLineupPrivate.team2 || { node1: [], node2: [], slotGear: {} };
      const sanitizedT1 = sanitizeTeamLineup(privT1, TEAM1_PICK_SET, draft.length);
      const sanitizedT2 = sanitizeTeamLineup(privT2, TEAM2_PICK_SET, draft.length);

      const newDraft = [...draft];
      applyTeamGearToDraft(newDraft, privT1, TEAM1_PICK_SET);
      applyTeamGearToDraft(newDraft, privT2, TEAM2_PICK_SET);

      const live = computeLiveLineupClock(lineupTimer, Date.now());
      saveDraft(newDraft);
      update(ref(db, `rooms/${roomID}`), {
        lineup: {
          team1: sanitizedT1,
          team2: sanitizedT2,
        },
        lineupCommitted: {
          team1: true,
          team2: true,
        },
        lineupTimer: {
          remaining: live.remaining,
          paused: true,
          startedAt: null,
        },
      });
    },
    [roomID, isLocked, isAdmin, role, rawLineupPrivate, draft, saveDraft, lineupCommitted, lineupTimer, lineupFirstLockTeam]
  );

  const uncommitTeamLineup = useCallback(
    (teamKey) => {
      if (!roomID || isLocked || !isAdmin) return;
      if (isTeamLineupRevealed(teamKey)) {
        const pickSet = teamKey === "team1" ? TEAM1_PICK_SET : TEAM2_PICK_SET;
        const pub = sanitizeTeamLineup(rawLineup[teamKey], pickSet, draft.length);
        const slotGear = {};
        pickSet.forEach((idx) => {
          const c = draft[idx];
          if (!c) return;
          slotGear[idx] = {
            eidolon: c.eidolon || "E0",
            hasLightCone: Boolean(c.lightCone),
            lightCone: c.lightCone || null,
            lightConeImage: c.lightConeImage || null,
            superimposition: c.superimposition || null,
          };
        });
        set(ref(db, `rooms/${roomID}/lineupPrivate/${teamKey}`), {
          ...pub,
          slotGear,
        });
      }
      set(ref(db, `rooms/${roomID}/lineupCommitted/${teamKey}`), false);
    },
    [roomID, isLocked, isAdmin, isTeamLineupRevealed, rawLineup, draft]
  );

  const toggleLineupTimer = useCallback(() => {
    if (!isAdmin || !roomID) return;
    const now = Date.now();
    const live = computeLiveLineupClock(lineupTimer, now);
    if (lineupTimer?.startedAt && !lineupTimer?.paused && live.remaining > 0) {
      set(ref(db, `rooms/${roomID}/lineupTimer`), {
        remaining: live.remaining,
        paused: true,
        startedAt: null,
      });
    } else {
      set(ref(db, `rooms/${roomID}/lineupTimer`), {
        remaining: live.remaining > 0 ? live.remaining : LINEUP_TIMER_SECONDS,
        paused: false,
        startedAt: now,
      });
    }
  }, [isAdmin, roomID, lineupTimer]);

  const resetLineupTimer = useCallback(() => {
    if (!isAdmin || !roomID) return;
    set(ref(db, `rooms/${roomID}/lineupTimer`), {
      remaining: LINEUP_TIMER_SECONDS,
      paused: false,
      startedAt: Date.now(),
    });
  }, [isAdmin, roomID]);

  const toggleHostShowcaseMode = useCallback(() => {
    if (!isAdmin || !roomID || !isDraftComplete) return;
    set(ref(db, `rooms/${roomID}/hostShowcaseMode`), !hostShowcaseMode);
  }, [isAdmin, roomID, isDraftComplete, hostShowcaseMode]);

  const undoPick = () => {
    if (!isAdmin || !roomID || draft.length === 0) return;
    const newDraft = draft.slice(0, -1);
    const nextTeam = DRAFT_ORDER[newDraft.length] || "team1";
    const now = Date.now();
    const settled = settleTimerSnapshot(timerData, now);

    saveDraft(newDraft);
    setStagedChar(null);
    remove(ref(db, `rooms/${roomID}/stagedPick`)).catch(() => {});
    setTeamPeekBanPick(false);
    if (hostShowcaseMode) {
      set(ref(db, `rooms/${roomID}/hostShowcaseMode`), false);
    }
    set(ref(db, `rooms/${roomID}/lineupTimer`), {
      remaining: LINEUP_TIMER_SECONDS,
      paused: true,
      startedAt: null,
    });
    set(ref(db, `rooms/${roomID}/timer`), {
      ...settled,
      activeTeam: nextTeam,
      turnStartedAt:
        newDraft.length >= CLOCK_START_INDEX && !isLocked && !settled.paused
          ? now
          : null,
    });
  };

  const executeResetRoom = () => {
    if (!isAdmin || !roomID) return;
    saveDraft([]);
    setStagedChar(null);
    remove(ref(db, `rooms/${roomID}/stagedPick`)).catch(() => {});
    setTeamPeekBanPick(false);
    set(ref(db, `rooms/${roomID}/bans`), []);
    set(ref(db, `rooms/${roomID}/bossPick`), []);
    set(ref(db, `rooms/${roomID}/teamBans`), { team1: [], team2: [] });
    set(ref(db, `rooms/${roomID}/banMode`), "global");
    set(ref(db, `rooms/${roomID}/locked`), false);
    set(ref(db, `rooms/${roomID}/matchResult`), DEFAULT_MATCH_RESULT);
    set(ref(db, `rooms/${roomID}/lineup`), DEFAULT_LINEUP);
    set(ref(db, `rooms/${roomID}/lineupPrivate`), DEFAULT_LINEUP_PRIVATE);
    set(ref(db, `rooms/${roomID}/lineupCommitted`), DEFAULT_LINEUP_COMMITTED);
    set(ref(db, `rooms/${roomID}/hostShowcaseMode`), false);
    set(ref(db, `rooms/${roomID}/lineupTimer`), {
      remaining: LINEUP_TIMER_SECONDS,
      paused: true,
      startedAt: null,
    });
    set(ref(db, `rooms/${roomID}/timer`), {
      activeTeam: "team1",
      paused: false,
      turnStartedAt: null,
      team1: { reserve: 600, penalty: 0 },
      team2: { reserve: 600, penalty: 0 },
    });
    setConfirmDialog(null);
  };

  const executeCloseRoom = () => {
    if (!isAdmin || !roomID) return;
    remove(ref(db, `rooms/${roomID}`));
    setConfirmDialog(null);
    navigate("/");
  };

  const toggleBossPick = (boss) => {
    if (!isAdmin || !roomID) return;
    const exists = bossPick.some((b) => b.name === boss.name);
    let newPick = [...bossPick];
    if (exists) {
      newPick = newPick.filter((b) => b.name !== boss.name);
    } else {
      if (newPick.length >= 2) return;
      newPick.push(boss);
    }
    set(ref(db, `rooms/${roomID}/bossPick`), newPick);
  };

  const applyGachaBossPick = useCallback(
    (remainingBosses) => {
      if (!isAdmin || !roomID || isLocked) return;
      const nextBosses = Array.isArray(remainingBosses)
        ? remainingBosses.slice(0, 2)
        : [];
      set(ref(db, `rooms/${roomID}/bossPick`), nextBosses);
    },
    [isAdmin, roomID, isLocked]
  );

  // Game 2 team-ban wheel: load the 8 picks of a finished Game 1 room (matchHistory)
  const loadGame1Picks = useCallback(
    async (game1RoomID) => {
      const id = String(game1RoomID || "").trim().replace(/^#/, "");
      if (!id) return { error: "empty" };
      let val = null;
      if (id.length <= 8) {
        // Short code as shown in the rooms list (#abc123 = last 6 chars of the room ID)
        const allSnap = await get(ref(db, "matchHistory"));
        const all = allSnap.val() || {};
        const key = Object.keys(all).find((k) => k.toLowerCase().endsWith(id.toLowerCase()));
        val = key ? all[key] : null;
      } else {
        const snap = await get(ref(db, `matchHistory/${id}`));
        val = snap.val();
      }
      if (!val) return { error: "notFound" };
      const slotAt = (i) => (val.draft ? val.draft[i] : null);
      const picksOf = (indices) =>
        indices
          .map(slotAt)
          .filter((c) => c && c.characterName)
          .map((c) => ({
            characterName: c.characterName,
            imageIcon: c.imageIcon || "",
            imageFull: c.imageFull || "",
            rarity: Number(c.rarity) === 5 ? 5 : 4,
          }));
      const { team1PickIndices, team2PickIndices } = resolveMatchDraftIndices(val, {
        defaultLegacy: true,
      });
      const oldTeam1 = picksOf(team1PickIndices);
      const oldTeam2 = picksOf(team2PickIndices);
      const n1 = normalizeTeamName(val.team1Name);
      const n2 = normalizeTeamName(val.team2Name);
      const c1 = normalizeTeamName(team1);
      const c2 = normalizeTeamName(team2);
      if (n1 === c1 && n2 === c2) return { team1: oldTeam1, team2: oldTeam2 };
      if (n1 === c2 && n2 === c1) return { team1: oldTeam2, team2: oldTeam1 };
      return { error: "teamMismatch" };
    },
    [team1, team2]
  );

  const applyGachaTeamBans = useCallback(
    ({ team1: t1List, team2: t2List }) => {
      if (!isAdmin || !roomID || isLocked) return;
      update(ref(db, `rooms/${roomID}`), {
        banMode: "team",
        bans: [],
        teamBans: {
          team1: (Array.isArray(t1List) ? t1List : []).slice(0, 2),
          team2: (Array.isArray(t2List) ? t2List : []).slice(0, 2),
        },
      });
    },
    [isAdmin, roomID, isLocked]
  );

  const applyGachaGlobalBans = useCallback(
    (charList) => {
      if (!isAdmin || !roomID || isLocked) return;
      const clean = (Array.isArray(charList) ? charList : []).slice(0, 2);
      update(ref(db, `rooms/${roomID}`), {
        banMode: "global",
        bans: clean,
        teamBans: { team1: [], team2: [] },
      });
    },
    [isAdmin, roomID, isLocked]
  );

  const toggleSingleGachaGlobalBan = useCallback(
    (character) => {
      if (!isAdmin || !roomID || isLocked || !character?.characterName) return;
      const current =
        banMode === "global" && Array.isArray(bannedCharacters)
          ? bannedCharacters
          : [];
      const exists = current.some(
        (c) => c.characterName === character.characterName
      );
      let next;
      if (exists) {
        next = current.filter((c) => c.characterName !== character.characterName);
      } else if (current.length >= 2) {
        next = [current[1], character];
      } else {
        next = [...current, character];
      }
      update(ref(db, `rooms/${roomID}`), {
        banMode: "global",
        bans: next,
        teamBans: { team1: [], team2: [] },
      });
    },
    [isAdmin, roomID, isLocked, banMode, bannedCharacters]
  );

  const removeSingleGachaGlobalBan = useCallback(
    (charName) => {
      if (!isAdmin || !roomID || isLocked || !charName) return;
      if (banMode !== "global" || !Array.isArray(bannedCharacters)) return;
      const next = bannedCharacters.filter((c) => c.characterName !== charName);
      set(ref(db, `rooms/${roomID}/bans`), next);
    },
    [isAdmin, roomID, isLocked, banMode, bannedCharacters]
  );

  const toggleGlobalBan = (character) => {
    if (!isAdmin || !roomID) return;
    const exists = bannedCharacters.some(
      (c) => c.characterName === character.characterName
    );
    let next = [...bannedCharacters];
    if (exists) {
      next = next.filter((c) => c.characterName !== character.characterName);
    } else {
      if (next.length >= 2) return;
      next.push(character);
    }
    set(ref(db, `rooms/${roomID}/bans`), next);
  };

  const toggleTeamBan = (teamKey, character) => {
    if (!roomID) return;
    if (!isAdmin && viewerTeam !== teamKey) return;
    const currentList = teamBans[teamKey] || [];
    const exists = currentList.some(
      (c) => c.characterName === character.characterName
    );
    let nextTeamList = [...currentList];
    if (exists) {
      nextTeamList = nextTeamList.filter(
        (c) => c.characterName !== character.characterName
      );
    } else {
      if (nextTeamList.length >= 2) return;
      nextTeamList.push(character);
    }
    set(ref(db, `rooms/${roomID}/teamBans`), {
      ...teamBans,
      [teamKey]: nextTeamList,
    });
  };

  const openLCModal = (index) => {
    if (isLocked || !canEditSlot(index) || BAN_SLOTS_SET.has(index)) return;
    const char = lineupDraft[index];
    if (!char) return;
    setSelectedSlot(index);
    setSelectedLC(char.lightCone || { lightConeName: "none", imageUrl: "" });
    setLcSearch("");
    setShowLCModal(true);
  };

  const getSlotOwnerTeam = (index) =>
    TEAM1_PICK_SET.has(index) ? "team1" : TEAM2_PICK_SET.has(index) ? "team2" : null;

  const isPrivateLineupEdit = (index) => {
    const owner = getSlotOwnerTeam(index);
    return Boolean(
      activeScreen === "lineup" &&
        owner &&
        role === owner &&
        !lineupCommitted[owner]
    );
  };

  const applyLightConeToSlot = (lcObj) => {
    if (selectedSlot === null || !lcObj || !canEditSlot(selectedSlot)) return;
    const baseChar = lineupDraft[selectedSlot];
    if (!baseChar) return;
    const nextLightCone = lcObj.lightConeName === "none" ? null : lcObj;
    const nextLightConeImage = lcObj.lightConeName === "none" ? null : lcObj.imageUrl;
    const nextSuperimposition =
      lcObj.lightConeName === "none" ? null : baseChar.superimposition || "S1";

    if (isPrivateLineupEdit(selectedSlot)) {
      const owner = getSlotOwnerTeam(selectedSlot);
      update(ref(db, `rooms/${roomID}/lineupPrivate/${owner}/slotGear/${selectedSlot}`), {
        eidolon: baseChar.eidolon || "E0",
        hasLightCone: Boolean(nextLightCone),
        lightCone: nextLightCone,
        lightConeImage: nextLightConeImage,
        superimposition: nextSuperimposition,
      });
      setShowLCModal(false);
      return;
    }

    const newDraft = [...draft];
    newDraft[selectedSlot] = {
      ...newDraft[selectedSlot],
      lightCone: nextLightCone,
      lightConeImage: nextLightConeImage,
      superimposition: nextSuperimposition,
    };
    saveDraft(newDraft);
    setShowLCModal(false);
  };

  const changeEidolon = (index, value) => {
    if (!canEditSlot(index) || !lineupDraft[index]) return;
    if (isPrivateLineupEdit(index)) {
      const owner = getSlotOwnerTeam(index);
      const baseChar = lineupDraft[index];
      update(ref(db, `rooms/${roomID}/lineupPrivate/${owner}/slotGear/${index}`), {
        eidolon: value,
        hasLightCone: Boolean(baseChar.lightCone),
        lightCone: baseChar.lightCone || null,
        lightConeImage: baseChar.lightConeImage || null,
        superimposition: baseChar.superimposition || null,
      });
      return;
    }
    const newDraft = [...draft];
    newDraft[index] = { ...newDraft[index], eidolon: value };
    saveDraft(newDraft);
  };

  const changeSuperimposition = (index, value) => {
    if (!canEditSlot(index) || !lineupDraft[index]) return;
    if (isPrivateLineupEdit(index)) {
      const owner = getSlotOwnerTeam(index);
      const baseChar = lineupDraft[index];
      update(ref(db, `rooms/${roomID}/lineupPrivate/${owner}/slotGear/${index}`), {
        eidolon: baseChar.eidolon || "E0",
        hasLightCone: Boolean(baseChar.lightCone),
        lightCone: baseChar.lightCone || null,
        lightConeImage: baseChar.lightConeImage || null,
        superimposition: value,
      });
      return;
    }
    const newDraft = [...draft];
    newDraft[index] = { ...newDraft[index], superimposition: value };
    saveDraft(newDraft);
  };

  const updateMatchField = (teamKey, field, rawValue) => {
    if (!isAdmin || !roomID) return;
    const parsed = rawValue === "" ? 0 : Math.max(0, Number(rawValue) || 0);
    const next = {
      ...matchResult,
      [teamKey]: {
        ...matchResult[teamKey],
        [field]: parsed,
      },
    };
    setMatchResult(next);
    set(ref(db, `rooms/${roomID}/matchResult`), next);
  };

  const isOfficialBtc = isOfficialHostDiscord(discordUser, officialHostsMap);

  const toggleFinalizeResult = () => {
    if (!isAdmin || !roomID) return;
    const nextFinalized = !matchResult.isFinalized;
    const nextOfficial = nextFinalized ? isOfficialBtc : false;
    const next = {
      ...matchResult,
      isFinalized: nextFinalized,
      isOfficial: nextOfficial,
    };
    setMatchResult(next);
    set(ref(db, `rooms/${roomID}/matchResult`), next);
    set(ref(db, `rooms/${roomID}/isOfficial`), nextOfficial);

    if (nextFinalized && isOfficialBtc) {
      const winnerName =
        team1TotalPoint < team2TotalPoint
          ? team1
          : team2TotalPoint < team1TotalPoint
          ? team2
          : "DRAW";
      const historyPayload = JSON.parse(
        JSON.stringify({
          roomID,
          draftFormat: CURRENT_DRAFT_FORMAT,
          isOfficial: true,
          publishedByDiscordId: discordUser?.id || "",
          team1Name: team1,
          team2Name: team2,
          createdAt: roomCreatedAt || Date.now(),
          finalizedAt: Date.now(),
          bossPick: bossPick || [],
          banMode: banMode || "global",
          bans: bannedCharacters || [],
          teamBans: teamBans || { team1: [], team2: [] },
          draft: draft || [],
          lineup: rawLineup || DEFAULT_LINEUP,
          matchResult: next,
          team1Stats: {
            totalCost: Number(t1Stats.totalCost.toFixed(1)),
            basePoint: Number(t1Stats.basePoint.toFixed(2)),
            totalPoint: Number(team1TotalPoint.toFixed(2)),
          },
          team2Stats: {
            totalCost: Number(t2Stats.totalCost.toFixed(1)),
            basePoint: Number(t2Stats.basePoint.toFixed(2)),
            totalPoint: Number(team2TotalPoint.toFixed(2)),
          },
          winner: winnerName,
        })
      );
      set(ref(db, `matchHistory/${roomID}`), historyPayload);
    }
  };

  // Filtered & sorted character list
  const filteredCharacters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters
      .filter((c) => {
        const name = (c.characterName || "").toLowerCase();
        if (q && !name.includes(q)) return false;

        const rarity = Number(c.rarity) === 5 ? 5 : 4;
        if (rarityFilter === "5" && rarity !== 5) return false;
        if (rarityFilter === "4" && rarity !== 4) return false;

        if (!matchesElementAndPath(c, elementFilter, pathFilter)) return false;

        if (hideUnavailable) {
          if (
            pickedSet.has(c.characterName) ||
            isCharBannedForCurrentTurn(c.characterName)
          ) {
            return false;
          }
        }
        return true;
      })
      .toSorted((a, b) => {
        if (sortBy === "cost-asc") return Number(a.E0 ?? 0) - Number(b.E0 ?? 0);
        if (sortBy === "cost-desc") return Number(b.E0 ?? 0) - Number(a.E0 ?? 0);
        return (a.characterName || "").localeCompare(b.characterName || "");
      });
  }, [
    characters,
    search,
    rarityFilter,
    elementFilter,
    pathFilter,
    hideUnavailable,
    sortBy,
    pickedSet,
    isCharBannedForCurrentTurn,
  ]);

  // Filtered Light Cones (same Path as character, matches name, pins signature LC first)
  const slotOwnerObj = selectedSlot !== null ? draft[selectedSlot] : null;
  const slotOwnerName = slotOwnerObj?.characterName || "";
  const slotOwnerPath =
    getCharPath(slotOwnerObj) ||
    getCharPath(
      characters.find(
        (c) => (c.characterName || "").trim().toLowerCase() === slotOwnerName.trim().toLowerCase()
      )
    );

  const filteredLC = useMemo(
    () => filterAndSortLightCones(lightcones, lcSearch, slotOwnerName, slotOwnerPath),
    [lightcones, lcSearch, slotOwnerName, slotOwnerPath]
  );

  const filteredBanCharacters = useMemo(() => {
    const q = banSearch.trim().toLowerCase();
    if (!q) return characters;
    return characters.filter((c) =>
      (c.characterName || "").toLowerCase().includes(q)
    );
  }, [characters, banSearch]);

  // Team Cost & Match Score calculations
  const computeTeamStats = (slots) => {
    let totalCost = 0;
    let pickedCount = 0;
    let bannedCount = 0;

    slots.forEach((s) => {
      const char = lineupDraft[s.index];
      if (!char) return;
      if (BAN_SLOTS_SET.has(s.index)) {
        bannedCount += 1;
        return;
      }
      pickedCount += 1;
      const charPoint = Number(char[`point${char.eidolon}`] ?? 0);
      const lcPoint =
        char.lightCone && char.superimposition
          ? Number(char.lightCone[char.superimposition] ?? 0)
          : 0;
      totalCost += charPoint + lcPoint;
    });

    const basePoint = (totalCost - 30) / 5;
    return { totalCost, basePoint, pickedCount, bannedCount };
  };

  const t1Stats = computeTeamStats(TEAM1_SLOTS);
  const t2Stats = computeTeamStats(TEAM2_SLOTS);

  const team1Extra =
    Number(matchResult.team1.firstHalf || 0) +
    Number(matchResult.team1.secondHalf || 0) +
    Number(matchResult.team1.deaths || 0) +
    Number(matchResult.team1.penalty || 0);

  const team2Extra =
    Number(matchResult.team2.firstHalf || 0) +
    Number(matchResult.team2.secondHalf || 0) +
    Number(matchResult.team2.deaths || 0) +
    Number(matchResult.team2.penalty || 0);

  const team1TotalPoint = t1Stats.basePoint + team1Extra;
  const team2TotalPoint = t2Stats.basePoint + team2Extra;

  let finalWinner = null;
  if (isDraftComplete && matchResult.isFinalized) {
    if (team1TotalPoint < team2TotalPoint) finalWinner = team1;
    else if (team2TotalPoint < team1TotalPoint) finalWinner = team2;
    else finalWinner = "DRAW";
  }

  // Missing Room ID guard state
  if (!roomID) {
    return (
      <div className="draft-page">
        <div
          className="lc-box compact-modal"
          style={{ margin: "80px auto", textAlign: "center", alignItems: "center" }}
        >
          <h3>{t("draft.missingRoomTitle")}</h3>
          <p className="modal-desc">
            {t("draft.missingRoomDesc")}
          </p>
          <div className="lc-buttons" style={{ justifyContent: "center", width: "100%" }}>
            <Link to="/rooms" className="custom-btn btn-undo" style={{ textDecoration: "none" }}>
              {t("home.viewActiveRoomsBtn")}
            </Link>
            <Link to="/" className="custom-btn btn-setup-boss" style={{ textDecoration: "none" }}>
              {t("common.backHome")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const spectatorUrl = `/draft?room=${encodeURIComponent(roomID)}&team1=${encodeURIComponent(
    team1
  )}&team2=${encodeURIComponent(team2)}`;

  if (isGateCheckPending) {
    return (
      <div className="draft-page">
        <div
          className="lc-box compact-modal"
          style={{ margin: "80px auto", textAlign: "center", alignItems: "center" }}
        >
          <p className="modal-desc" style={{ margin: 0 }}>
            {t("common.loadingUi")}
          </p>
        </div>
      </div>
    );
  }

  if (requiresDiscordLogin) {
    return (
      <div className="draft-page">
        <div
          className="lc-box compact-modal"
          style={{ margin: "80px auto", maxWidth: "460px", gap: "14px" }}
        >
          <h3>{t("draft.loginRequiredTitle")}</h3>
          <p className="modal-desc">
            {t("draft.loginRequiredDesc", { id: roomID.slice(-6), t1: team1, t2: team2 })}
          </p>
          <div
            className="lc-buttons"
            style={{ justifyContent: "space-between", width: "100%", flexWrap: "wrap" }}
          >
            <Link to={spectatorUrl} className="custom-btn btn-undo" style={{ textDecoration: "none" }}>
              {t("draft.watchAsSpectator")}
            </Link>
            <DiscordLoginButton />
          </div>
        </div>
      </div>
    );
  }

  if (!isRoomAuthorized) {
    const handleUnlockRoom = async (e) => {
      e.preventDefault();
      const typed = roomAuthInput.trim();
      let matched = false;
      if (roomPasswordHash) {
        const typedHash = await hashRoomPassword(roomID, typed);
        matched = typedHash === roomPasswordHash;
      } else if (roomLegacyPassword) {
        matched = typed === roomLegacyPassword;
      }

      if (matched) {
        saveRoomSessionAuth(roomID, expectedRoomSecret, discordUser?.id);
        if (discordUser?.id) {
          update(ref(db, `rooms/${roomID}/allowedDiscordIds/${discordUser.id}`), {
            id: discordUser.id,
            displayName: discordUser.displayName,
            username: discordUser.username,
            avatarUrl: discordUser.avatarUrl,
            role: requestedRole,
            addedAt: Date.now(),
          }).catch(() => {});
        }
        setRoomAuthError("");
        setRoomUnlockedVersion((v) => v + 1);
      } else {
        setRoomAuthError(t("draft.wrongPassword"));
      }
    };

    return (
      <div className="draft-page">
        <form
          onSubmit={handleUnlockRoom}
          className="lc-box compact-modal"
          style={{ margin: "80px auto", maxWidth: "460px", gap: "14px" }}
        >
          <h3>{t("draft.passwordTitle")}</h3>
          <p className="modal-desc">
            {t("draft.passwordDesc", { id: roomID.slice(-6), t1: team1, t2: team2 })}
          </p>
          <div style={{ display: "flex", justifyContent: "flex-start", width: "100%" }}>
            <DiscordLoginButton compact />
          </div>
          <input
            type="password"
            className="lc-search"
            placeholder={t("draft.passwordPlaceholder")}
            value={roomAuthInput}
            onChange={(e) => {
              setRoomAuthInput(e.target.value);
              if (roomAuthError) setRoomAuthError("");
            }}
            autoFocus
          />
          {roomAuthError && (
            <div style={{ color: "var(--status-danger-text)", fontSize: "13px", fontWeight: 600 }}>
              {roomAuthError}
            </div>
          )}
          <div className="lc-buttons" style={{ justifyContent: "flex-end", width: "100%" }}>
            <Link to={spectatorUrl} className="custom-btn btn-undo" style={{ textDecoration: "none" }}>
              {t("draft.watchAsSpectator")}
            </Link>
            <button type="submit" className="custom-btn btn-setup-boss">
              {t("draft.unlockRoom")}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const roleLabel =
    role === "host"
      ? t("draft.roleHost")
      : role === "team1"
      ? t("draft.roleTeam1", { name: team1 })
      : role === "team2"
      ? t("draft.roleTeam2", { name: team2 })
      : t("draft.roleSpectator");

  const activeTeamDisplayName = currentTurn === "team2" ? team2 : team1;
  const activeStagedPick =
    canPick && stagedChar
      ? stagedChar
      : remoteStagedPick && remoteStagedPick.turnIndex === nextPickIndex
      ? remoteStagedPick
      : null;

  const renderSlotContent = (index) => {
    const char = draft[index];
    const isBan = BAN_SLOTS_SET.has(index);

    if (!char) {
      if (index === nextPickIndex && activeStagedPick) {
        return (
          <div className={`staged-slot-preview ${isBan ? "is-ban" : ""}`}>
            <img
              className="staged-slot-portrait"
              src={resolveAssetUrl(activeStagedPick.imageFull || activeStagedPick.imageIcon)}
              alt={activeStagedPick.characterName}
            />
            <div className="staged-slot-overlay" />
            <span className="staged-slot-tag">
              {isBan ? t("draft.selectingBan") : t("draft.selectingPick")}
            </span>
            <span className="staged-slot-name" title={activeStagedPick.characterName}>
              {activeStagedPick.characterName}
            </span>
          </div>
        );
      }

      return (
        <div className="empty-slot-placeholder">
          <span className="empty-slot-turn">
            {isBan ? `#${index + 1}` : `Pick #${index + 1}`}
          </span>
          {isBan && <span className="empty-slot-kind ban">BAN</span>}
        </div>
      );
    }

    const rarity = Number(char.rarity) === 5 ? 5 : 4;

    return (
      <div
        className={`filled-slot-card rarity-${rarity} ${isBan ? "is-banned-card" : ""}`}
      >
        <img
          className="filled-slot-portrait"
          src={resolveAssetUrl(char.imageFull)}
          alt={char.characterName}
        />

        {isBan ? (
          <div className="slot-top-hud">
            <span className="slot-ban-tag">BAN #{index + 1}</span>
          </div>
        ) : (
          showWinRate && (() => {
            const stat = charWinRateMap.get(String(char.characterName || "").trim().toLowerCase());
            const decided = (stat?.wins || 0) + (stat?.losses || 0);
            const pct = decided > 0 ? Math.round(stat.winRate * 10) / 10 : null;
            const tierCls =
              pct === null
                ? "is-neutral"
                : pct >= 55
                ? "is-high"
                : pct >= 45
                ? "is-mid"
                : "is-low";
            return (
              <div className="slot-top-hud is-centered">
                <span
                  className={`slot-winrate-tag ${tierCls}`}
                  title={decided > 0 ? `${stat.wins}W - ${stat.losses}L` : undefined}
                >
                  {pct !== null ? `WR ${pct}%` : "WR —"}
                </span>
              </div>
            );
          })()
        )}

        <div className="slot-bottom-hud">
          <div className="slot-char-name" title={char.characterName}>
            {char.characterName}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="draft-page draft-live">
      {/* ===== BROADCAST TOP BAR ===== */}
      <header className="draft-topbar">
        <div className="topbar-brand">
          <span className="meta-pill mono">{t("draft.roomPill", { id: roomID.slice(-6) })}</span>
          <span className="meta-pill">
            {banMode === "team" ? t("draft.banModeTeam") : t("draft.banModeGlobal")}
          </span>
        </div>

        <div
          className={`turn-status-banner ${
            isLocked || timerData?.paused
              ? "turn-paused"
              : isDraftComplete
              ? "turn-complete"
              : currentTurn === "team2"
              ? "turn-team2"
              : "turn-team1"
          }`}
          aria-live="polite"
        >
          {isLocked ? (
            <span>{t("draft.draftLockedPill")}</span>
          ) : timerData?.paused && !isDraftComplete ? (
            <span>
              {t("draft.timerPausedText", { turn: nextPickIndex + 1, total: DRAFT_ORDER.length })}
            </span>
          ) : isDraftComplete ? (
            <span>
              {matchResult.isFinalized
                ? t("draft.statusFinalized")
                : t("draft.statusDraftDone", { total: DRAFT_ORDER.length })}
            </span>
          ) : (
            <>
              <span className="turn-step-tag">
                {t("draft.turnBadge", { turn: nextPickIndex + 1, total: DRAFT_ORDER.length })}
              </span>
              <span>
                {t("draft.teamTurnAction", {
                  team: activeTeamDisplayName,
                  action: isCurrentTurnBan ? t("draft.actionBanUpper") : t("draft.actionPickUpper"),
                })}
              </span>
            </>
          )}
        </div>

        <div className="topbar-actions">
          {/* language toggle hidden */}
          {activeScreen === "ban-pick" && (
            <button
              type="button"
              className={`screen-switch-btn ${showWinRate ? "active" : ""}`}
              onClick={() => setShowWinRate((v) => !v)}
              aria-pressed={showWinRate}
              title={t("draft.toggleWinRateTitle")}
            >
              {showWinRate ? t("draft.hideWinRateBtn") : t("draft.showWinRateBtn")}
            </button>
          )}
          <span className={`meta-pill role-${role}`}>{roleLabel}</span>

          {isDraftComplete && isAdmin && (
            <button
              type="button"
              className={`screen-switch-btn ${hostShowcaseMode ? "active" : ""}`}
              onClick={toggleHostShowcaseMode}
            >
              {hostShowcaseMode ? t("draft.hostShowcaseToBanPick") : t("draft.hostShowcaseToLineup")}
            </button>
          )}

          {isDraftComplete && isTeamRole && (
            <button
              type="button"
              className={`screen-switch-btn ${!teamPeekBanPick ? "active" : ""}`}
              onClick={() => setTeamPeekBanPick((v) => !v)}
            >
              {teamPeekBanPick ? t("draft.teamPeekToLineup") : t("draft.teamPeekToBanPick")}
            </button>
          )}

          {isDraftComplete && role === "spectator" && (
            <button
              type="button"
              className={`screen-switch-btn ${activeScreen === "lineup" ? "active" : ""}`}
              onClick={() =>
                setSpectatorViewScreen(activeScreen === "lineup" ? "ban-pick" : "lineup")
              }
            >
              {activeScreen === "lineup"
                ? t("draft.teamPeekToBanPick")
                : t("draft.hostShowcaseToLineup")}
            </button>
          )}
        </div>
      </header>

      {usingFallbackData && (
        <div className="data-notice-bar" role="status">
          <span>
            {t("common.sheetsFallbackNotice")}
          </span>
          <button type="button" onClick={() => loadBalanceData(undefined, true)}>
            {t("common.retryLoad")}
          </button>
        </div>
      )}

      {/* ===== LINEUP ARRANGEMENT & SHOWCASE STAGE ===== */}
      {activeScreen === "lineup" ? (
        <>
          <LineupStage
            draft={lineupDraft}
            team1Name={team1}
            team2Name={team2}
            team1PickIndices={TEAM1_PICK_INDICES}
            team2PickIndices={TEAM2_PICK_INDICES}
            lineup={lineup}
            lineupCommitted={lineupCommitted}
            lineupFirstLockTeam={lineupFirstLockTeam}
            bossPick={bossPick}
            role={role}
            isLocked={isLocked}
            canEditTeam={canEditTeamLineup}
            onUpdateTeamLineup={updateTeamLineup}
            onCommitTeamLineup={commitTeamLineup}
            onUncommitTeamLineup={uncommitTeamLineup}
            onOpenLCModal={openLCModal}
            onChangeEidolon={changeEidolon}
            onChangeSuperimposition={changeSuperimposition}
            resolveAssetUrl={resolveAssetUrl}
            getCharacterVideoUrl={resolvePreloadedVideoUrl}
            t1Stats={t1Stats}
            t2Stats={t2Stats}
            team1TotalPoint={team1TotalPoint}
            team2TotalPoint={team2TotalPoint}
            matchResult={matchResult}
            finalWinner={finalWinner}
            isAdmin={isAdmin}
            onUpdateMatchField={updateMatchField}
            lineupTimer={lineupTimer}
            onToggleLineupTimer={toggleLineupTimer}
            onResetLineupTimer={resetLineupTimer}
          />

          {isAdmin && (
            <div className="lineup-host-bar">
              <div className="button-group">
                <button
                  type="button"
                  className={`finalize-result-btn ${
                    matchResult.isFinalized ? "reopen" : ""
                  }`}
                  onClick={toggleFinalizeResult}
                  title={
                    isOfficialBtc
                      ? t("draft.officialMatchLabel")
                      : t("draft.customRoomLabel")
                  }
                >
                  {matchResult.isFinalized
                    ? t("draft.reopenScoring")
                    : isOfficialBtc
                    ? t("draft.finalizeOfficial")
                    : t("draft.finalizeRoom")}
                </button>
                <button
                  type="button"
                  className="custom-btn btn-setup-boss"
                  onClick={() => setShowBossModal(true)}
                >
                  {t("draft.selectBossBtn", { count: bossPick.length })}
                </button>
                <button
                  type="button"
                  className={`custom-btn ${
                    isLocked ? "btn-unlock-warn" : "btn-lock-safe"
                  }`}
                  onClick={toggleLock}
                >
                  {isLocked ? t("draft.unlockDraftBtn") : t("draft.lockDraftBtn")}
                </button>
                <button
                  type="button"
                  className="custom-btn btn-undo"
                  onClick={undoPick}
                  disabled={draft.length === 0}
                >
                  {t("draft.undoTurnBtn")}
                </button>
              </div>
              <div className="button-group">
                <button
                  type="button"
                  className="custom-btn btn-reset"
                  onClick={() => setConfirmDialog("reset")}
                >
                  {t("draft.resetRoomBtn")}
                </button>
                <button
                  type="button"
                  className="custom-btn btn-close-room"
                  onClick={() => setConfirmDialog("close")}
                >
                  {t("draft.closeRoomBtn")}
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {/* ===== MAIN 2-COLUMN BAN/PICK STAGE (22 SLOTS + SIDE SPOTLIGHT) ===== */}
          <main className="draft-container draft-banpick-stage">
        <div className="team-slots-center">
          {/* TEAM 1 BOARD */}
          <section
            className={`team-col ${
              !isDraftComplete && currentTurn === "team1" ? "is-active-team-blue" : ""
            }`}
            aria-label={t("draft.teamLineupAria", { team: team1 })}
          >
            <div className="team-top-row">
              <div
                className={`team-header blue ${
                  !isDraftComplete && currentTurn === "team1" ? "active-turn" : ""
                }`}
              >
                <span>{team1}</span>
                {!isDraftComplete && currentTurn === "team1" && (
                  <span className="turn-live-pill">
                    {isCurrentTurnBan ? t("draft.actionBanLabel") : t("draft.actionPickLabel")}
                  </span>
                )}
              </div>

              {banMode === "team" && (
                <div className="team-ban-row" aria-label={t("draft.teamBansAria", { team: team1 })}>
                  {[0, 1].map((slot) => {
                    const c = (teamBans.team1 || [])[slot];
                    return (
                      <button
                        key={slot}
                        type="button"
                        className={`ban-card ${isAdmin ? "is-clickable" : ""}`}
                        onClick={() => isAdmin && setShowBanModal(true)}
                        disabled={!isAdmin}
                        title={
                          c
                            ? t("draft.teamBanTooltip", { team: team1, name: c.characterName })
                            : t("draft.teamBanEmptyTooltip", { team: team1, slot: slot + 1 })
                        }
                      >
                        {c ? (
                          <>
                            <img src={resolveAssetUrl(c.imageIcon)} alt={c.characterName} />
                            <div className="ban-overlay">BAN</div>
                          </>
                        ) : (
                          <div className="ban-placeholder">{t("draft.banPlaceholder", { slot: slot + 1 })}</div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="team-clock-cost-group">
                <TeamClockPair timerData={timerData} teamKey="team1" />
              </div>
            </div>

            <div className="team-slots">
              <div className="slot-row">
                {TEAM1_SLOTS.map((s) => {
                  const isBanSlot = BAN_SLOTS_SET.has(s.index);
                  const hasChar = Boolean(draft[s.index]);

                  return (
                    <div
                      key={s.index}
                      data-slot-index={s.index}
                      aria-label={
                        hasChar
                          ? t("draft.turnSlotFilled", { turn: s.index + 1, name: draft[s.index].characterName })
                          : t("draft.turnSlotEmpty", { turn: s.index + 1, type: isBanSlot ? "Ban" : "Pick" })
                      }
                      className={`${s.cls} ${isBanSlot ? "is-ban-slot" : ""} ${
                        nextPickIndex === s.index ? "blink-slot" : ""
                      }`}
                    >
                      {renderSlotContent(s.index)}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* CENTER STRIP: BOSSES, MATCH VERDICT, GLOBAL BANS */}
          <div className="top-center-row">
            <div className="boss-container">
              <span className="cluster-heading">{t("draft.bossHeading")}</span>
              <div className="boss-list">
                {[0, 1].map((slot) => {
                  const b = bossPick[slot];
                  return (
                    <button
                      key={slot}
                      type="button"
                      className={`boss-card ${isAdmin ? "is-clickable" : ""}`}
                      onClick={() => isAdmin && setShowBossModal(true)}
                      disabled={!isAdmin}
                      title={b ? `Boss: ${b.name}` : t("draft.bossSlotTooltip", { slot: slot + 1 })}
                    >
                      {b ? (
                        <>
                          <img src={resolveAssetUrl(b.showImage || b.image)} alt={b.name} />
                          <div className="boss-label">{b.name}</div>
                        </>
                      ) : (
                        <div className="boss-placeholder">Boss {slot + 1}</div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="winner-container">
              <div className="winner">
                {finalWinner ? (
                  <div className="label is-final-winner">
                    {finalWinner === "DRAW"
                      ? t("draft.drawResultBanner", { score: team1TotalPoint.toFixed(2) })
                      : t("draft.winnerResultBanner", {
                          winner: finalWinner,
                          s1: team1TotalPoint.toFixed(2),
                          s2: team2TotalPoint.toFixed(2),
                        })}
                  </div>
                ) : isDraftComplete ? (
                  <div className="label">
                    {t("draft.allTurnsLockedNote", { total: DRAFT_ORDER.length })}
                  </div>
                ) : nextPickIndex < CLOCK_START_INDEX ? (
                  <div className="label">
                    {t("draft.clockStartNote", { turn: CLOCK_START_INDEX + 1 })}
                  </div>
                ) : null}

                {isAdmin && isDraftComplete && (
                  <button
                    type="button"
                    className={`finalize-result-btn ${
                      matchResult.isFinalized ? "reopen" : ""
                    }`}
                    onClick={toggleFinalizeResult}
                  >
                    {matchResult.isFinalized
                      ? t("draft.reopenScoring")
                      : t("draft.finalizeRoom")}
                  </button>
                )}
              </div>
            </div>

            {banMode === "global" ? (
              <div className="ban-container">
                <span className="cluster-heading">{t("draft.globalBanHeading")}</span>
                <div className="ban-list">
                  {[0, 1].map((slot) => {
                    const c = bannedCharacters[slot];
                    return (
                      <button
                        key={slot}
                        type="button"
                        className={`ban-card ${isAdmin ? "is-clickable" : ""}`}
                        onClick={() => isAdmin && setShowBanModal(true)}
                        disabled={!isAdmin}
                        title={
                          c ? t("draft.globalBanTooltip", { name: c.characterName }) : t("draft.globalBanEmptyTooltip", { slot: slot + 1 })
                        }
                      >
                        {c ? (
                          <>
                            <img
                              src={resolveAssetUrl(c.imageIcon)}
                              alt={c.characterName}
                            />
                            <div className="ban-overlay">BAN</div>
                          </>
                        ) : (
                          <div className="ban-placeholder">{t("draft.banPlaceholder", { slot: slot + 1 })}</div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="center-cluster">
                <span className="meta-pill">{t("draft.teamBanModePill")}</span>
              </div>
            )}
          </div>

          {/* TEAM 2 BOARD */}
          <section
            className={`team-col ${
              !isDraftComplete && currentTurn === "team2" ? "is-active-team-red" : ""
            }`}
            aria-label={t("draft.teamLineupAria", { team: team2 })}
          >
            <div className="team-top-row">
              <div
                className={`team-header red ${
                  !isDraftComplete && currentTurn === "team2" ? "active-turn" : ""
                }`}
              >
                <span>{team2}</span>
                {!isDraftComplete && currentTurn === "team2" && (
                  <span className="turn-live-pill">
                    {isCurrentTurnBan ? t("draft.actionBanLabel") : t("draft.actionPickLabel")}
                  </span>
                )}
              </div>

              {banMode === "team" && (
                <div className="team-ban-row" aria-label={t("draft.teamBansAria", { team: team2 })}>
                  {[0, 1].map((slot) => {
                    const c = (teamBans.team2 || [])[slot];
                    return (
                      <button
                        key={slot}
                        type="button"
                        className={`ban-card ${isAdmin ? "is-clickable" : ""}`}
                        onClick={() => isAdmin && setShowBanModal(true)}
                        disabled={!isAdmin}
                        title={
                          c
                            ? t("draft.teamBanTooltip", { team: team2, name: c.characterName })
                            : t("draft.teamBanEmptyTooltip", { team: team2, slot: slot + 1 })
                        }
                      >
                        {c ? (
                          <>
                            <img src={resolveAssetUrl(c.imageIcon)} alt={c.characterName} />
                            <div className="ban-overlay">BAN</div>
                          </>
                        ) : (
                          <div className="ban-placeholder">{t("draft.banPlaceholder", { slot: slot + 1 })}</div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="team-clock-cost-group">
                <TeamClockPair timerData={timerData} teamKey="team2" />
              </div>
            </div>

            <div className="team-slots">
              <div className="slot-row">
                {TEAM2_SLOTS.map((s) => {
                  const isBanSlot = BAN_SLOTS_SET.has(s.index);
                  const hasChar = Boolean(draft[s.index]);

                  return (
                    <div
                      key={s.index}
                      data-slot-index={s.index}
                      aria-label={
                        hasChar
                          ? t("draft.turnSlotFilled", { turn: s.index + 1, name: draft[s.index].characterName })
                          : t("draft.turnSlotEmpty", { turn: s.index + 1, type: isBanSlot ? "Ban" : "Pick" })
                      }
                      className={`${s.cls} ${isBanSlot ? "is-ban-slot" : ""} ${
                        nextPickIndex === s.index ? "blink-slot" : ""
                      }`}
                    >
                      {renderSlotContent(s.index)}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        <aside
          className={`staged-spotlight-panel ${
            currentTurn === "team2" ? "is-team2" : "is-team1"
          } ${isCurrentTurnBan ? "is-ban" : ""}`}
          aria-label={t("draft.spotlightAria")}
        >
          <div className="staged-spotlight-head">
            <span className="staged-spotlight-turn">
              {isDraftComplete
                ? t("draft.completedAllTurns")
                : t("draft.turnSpotlightHeader", {
                    turn: nextPickIndex + 1,
                    total: DRAFT_ORDER.length,
                    action: isCurrentTurnBan ? t("draft.actionBanShort") : t("draft.actionPickShort"),
                  })}
            </span>
            <span className="staged-spotlight-team">{activeTeamDisplayName}</span>
          </div>

          {activeStagedPick ? (
            <div className="staged-spotlight-card">
              <div className="staged-spotlight-media">
                <img
                  src={resolveAssetUrl(
                    activeStagedPick.imageFull || activeStagedPick.imageIcon
                  )}
                  alt={activeStagedPick.characterName}
                />
                <div className="staged-spotlight-vignette" />
                <div className="staged-spotlight-meta">
                  <span className="staged-spotlight-status">
                    {t("draft.consideringAction", {
                      action: isCurrentTurnBan ? t("draft.actionBanShort") : t("draft.actionPickShort"),
                    })}
                  </span>
                  <div className="staged-spotlight-name">
                    {activeStagedPick.characterName}
                  </div>
                  <span className="staged-spotlight-rarity">
                    {Number(activeStagedPick.rarity) === 5 ? "5★" : "4★"}
                  </span>
                </div>
              </div>

              {canPick && stagedChar && (
                <div className="staged-spotlight-actions">
                  <button
                    type="button"
                    className={`btn-confirm-pick ${
                      isCurrentTurnBan ? "is-ban-action" : ""
                    }`}
                    onClick={() => commitCharacterPick(stagedChar)}
                  >
                    {isCurrentTurnBan
                      ? t("draft.lockBanBtn", { name: stagedChar.characterName })
                      : t("draft.lockPickBtn", { name: stagedChar.characterName })}
                  </button>
                  <button
                    type="button"
                    className="btn-cancel-stage"
                    onClick={() => setStagedChar(null)}
                  >
                    {t("draft.cancelPickBtn")}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="staged-spotlight-empty">
              <div className="staged-spotlight-empty-title">
                {isDraftComplete
                  ? t("draft.lockedBothTeamsTitle")
                  : t("draft.teamSelectingTitle", { team: activeTeamDisplayName })}
              </div>
              <p className="staged-spotlight-empty-sub">
                {isDraftComplete
                  ? t("draft.lockedBothTeamsDesc")
                  : t("draft.spotlightEmptyDesc")}
              </p>
            </div>
          )}
        </aside>
      </main>

      {/* ===== CHARACTER POOL & HOST CONTROLS ===== */}
        {!isDraftComplete && role !== "spectator" && (
          <section className="grid-wrap" aria-label={t("draft.charListAria")}>
          {!isDraftComplete && role !== "spectator" && (
            <div
              className={`staged-pick-bar ${
                !activeStagedPick
                  ? "is-idle"
                  : !(canPick && stagedChar)
                  ? "is-preview"
                  : ""
              }`}
              role="region"
              aria-label={t("draft.stagedCharAria")}
            >
              <div className="staged-pick-info">
                {activeStagedPick ? (
                  <img
                    className="staged-pick-avatar"
                    src={resolveAssetUrl(activeStagedPick.imageIcon)}
                    alt={activeStagedPick.characterName}
                  />
                ) : (
                  <div className="staged-pick-avatar-empty" aria-hidden="true">
                    ?
                  </div>
                )}
                <div className="staged-pick-text">
                  <span className="staged-pick-title">
                    {activeStagedPick ? (
                      <>
                        {canPick && stagedChar
                          ? isCurrentTurnBan
                            ? t("draft.preparingBan")
                            : t("draft.preparingPick")
                          : t("draft.teamConsidering", {
                              team: activeTeamDisplayName,
                              action: isCurrentTurnBan
                                ? t("draft.actionBanShort")
                                : t("draft.actionPickShort"),
                            })}
                        : {activeStagedPick.characterName}
                      </>
                    ) : (
                      t("draft.noCharSelectedTitle")
                    )}
                  </span>
                  <span className="staged-pick-sub">
                    {activeStagedPick
                      ? `${t("draft.turnTeamMeta", {
                          turn: nextPickIndex + 1,
                          team: activeTeamDisplayName,
                        })} · ${Number(activeStagedPick.rarity) === 5 ? "5★" : "4★"}`
                      : t("draft.noCharSelectedSub", {
                          turn: nextPickIndex + 1,
                          team: activeTeamDisplayName,
                        })}
                  </span>
                </div>
              </div>
              <div className="staged-pick-actions">
                <button
                  type="button"
                  className="btn-cancel-stage"
                  disabled={!(canPick && stagedChar)}
                  onClick={() => setStagedChar(null)}
                >
                  {t("draft.cancelPickBtn")}
                </button>
                <button
                  type="button"
                  className={`btn-confirm-pick ${
                    isCurrentTurnBan ? "is-ban-action" : ""
                  }`}
                  disabled={!(canPick && stagedChar)}
                  onClick={() => stagedChar && commitCharacterPick(stagedChar)}
                >
                  {stagedChar
                    ? isCurrentTurnBan
                      ? t("draft.lockBanBtn", { name: stagedChar.characterName })
                      : t("draft.lockPickBtn", { name: stagedChar.characterName })
                    : isCurrentTurnBan
                    ? t("draft.lockBanIdleBtn")
                    : t("draft.lockPickIdleBtn")}
                </button>
              </div>
            </div>
          )}

          <div className="pool-toolbar-card">
            <div className="search-container">
              <input
                className="search-bar"
                aria-label={t("draft.searchCharAria")}
                placeholder={t("draft.searchCharPlaceholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canPick) {
                    if (stagedChar) {
                      commitCharacterPick(stagedChar);
                    } else if (filteredCharacters.length > 0) {
                      const firstValid = filteredCharacters.find(
                        (c) =>
                          !pickedSet.has(c.characterName) &&
                          !isCharBannedForCurrentTurn(c.characterName)
                      );
                      if (firstValid) setStagedChar(firstValid);
                    }
                  }
                }}
              />

              <select
                className="sort-select"
                aria-label={t("draft.sortCharAria")}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="name">{t("draft.sortNameAZ")}</option>
              </select>
            </div>

            <div className="filter-strip">
              <div className="filter-pills">
                {[
                  { id: "all", label: t("draft.allRarities") },
                  { id: "5", label: "5★" },
                  { id: "4", label: "4★" },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`filter-chip ${rarityFilter === tab.id ? "active" : ""}`}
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
              </div>

              <div className="filter-pills">
                <button
                  type="button"
                  className={`filter-chip ${hideUnavailable ? "active" : ""}`}
                  onClick={() => setHideUnavailable((v) => !v)}
                >
                  {hideUnavailable ? t("draft.hidingUnavailable") : t("draft.hideUnavailable")}
                </button>
                <button
                  type="button"
                  className="filter-chip"
                  disabled={isRefreshingData}
                  title={t("common.refreshPointsTitle")}
                  onClick={() => loadBalanceData(undefined, true)}
                >
                  {isRefreshingData ? t("common.refreshingPoints") : t("common.refreshPoints")}
                </button>
              </div>
            </div>

            {isAdmin && (
              <div className="admin-controls-bar">
                <div className="button-group">
                  <button
                    type="button"
                    className="custom-btn btn-gacha-wheel"
                    onMouseEnter={loadHostGachaModal}
                    onFocus={loadHostGachaModal}
                    onClick={() => setGachaModalTab("ban")}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <circle cx="12" cy="12" r="2.5" />
                      <path d="M12 3v6.5M12 14.5V21M3 12h6.5M14.5 12H21" />
                    </svg>
                    {t("draft.gachaBtn")}
                  </button>
                  <button
                    type="button"
                    className="custom-btn btn-setup-boss"
                    onClick={() => setShowBossModal(true)}
                  >
                    {t("draft.selectBossBtn", { count: bossPick.length })}
                  </button>
                  <button
                    type="button"
                    className="custom-btn btn-setup-ban"
                    onClick={() => setShowBanModeModal(true)}
                  >
                    {t("draft.setupBansBtn")}
                  </button>
                  <button
                    type="button"
                    className={`custom-btn btn-timer-pause ${
                      timerData?.paused ? "is-paused" : ""
                    }`}
                    onClick={togglePauseClock}
                    disabled={isDraftComplete}
                  >
                    {timerData?.paused ? t("draft.resumeTimerBtn") : t("draft.pauseTimerBtn")}
                  </button>
                  <button
                    type="button"
                    className={`custom-btn ${
                      isLocked ? "btn-unlock-warn" : "btn-lock-safe"
                    }`}
                    onClick={toggleLock}
                  >
                    {isLocked ? t("draft.unlockDraftBtn") : t("draft.lockDraftBtn")}
                  </button>
                  <button
                    type="button"
                    className="custom-btn btn-undo"
                    onClick={undoPick}
                    disabled={draft.length === 0}
                  >
                    {t("draft.undoTurnBtn")}
                  </button>
                </div>

                <div className="button-group">
                  <button
                    type="button"
                    className="custom-btn btn-reset"
                    onClick={() => setConfirmDialog("reset")}
                  >
                    {t("draft.resetRoomBtn")}
                  </button>
                  <button
                    type="button"
                    className="custom-btn btn-close-room"
                    onClick={() => setConfirmDialog("close")}
                  >
                    {t("draft.closeRoomBtn")}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="grid">
            {isLoadingData ? (
              <div className="empty-pool-state">
                {t("draft.loadingPool")}
              </div>
            ) : filteredCharacters.length === 0 ? (
              <div className="empty-pool-state">
                {t("draft.emptyPoolFilter")}
              </div>
            ) : (
              filteredCharacters.map((character) => (
                <CharacterTile
                  key={character.characterName}
                  character={character}
                  isPicked={draftPickSet.has(character.characterName)}
                  isBanned={
                    draftBanSet.has(character.characterName) ||
                    isCharBannedForCurrentTurn(character.characterName)
                  }
                  canPick={canPick}
                  isStaged={activeStagedPick?.characterName === character.characterName}
                  isBanTurn={isCurrentTurnBan}
                  onSelect={handleStageCharacter}
                />
              ))
            )}
          </div>
        </section>
        )}
      
        </>
      )}

      {/* ===== MODAL: BAN MODE ===== */}
      {showBanModeModal && (
        <div
          className="lc-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ban-mode-title"
          onClick={() => setShowBanModeModal(false)}
        >
          <div className="lc-box compact-modal" onClick={(e) => e.stopPropagation()}>
            <h3 id="ban-mode-title">{t("draft.banModeModalTitle")}</h3>
            <p className="modal-desc">
              {t("draft.banModeModalDesc")}
            </p>
            <div className="ban-mode-choices">
              <button
                type="button"
                className="ban-mode-card-btn"
                onClick={() => {
                  update(ref(db, `rooms/${roomID}`), {
                    banMode: "global",
                    teamBans: { team1: [], team2: [] },
                  });
                  setBanSearch("");
                  setShowBanModeModal(false);
                  setShowBanModal(true);
                }}
              >
                <strong>{t("draft.globalBanOptionTitle")}</strong>
                <span>{t("draft.globalBanOptionDesc")}</span>
              </button>

              <button
                type="button"
                className="ban-mode-card-btn"
                onClick={() => {
                  update(ref(db, `rooms/${roomID}`), {
                    banMode: "team",
                    bans: [],
                  });
                  setBanSearch("");
                  setShowBanModeModal(false);
                  setShowBanModal(true);
                }}
              >
                <strong>{t("draft.teamBanOptionTitle")}</strong>
                <span>{t("draft.teamBanOptionDesc")}</span>
              </button>
            </div>
            <div className="lc-buttons">
              {isAdmin && (
                <button
                  type="button"
                  className="custom-btn btn-gacha-wheel"
                  onMouseEnter={loadHostGachaModal}
                  onFocus={loadHostGachaModal}
                  onClick={() => {
                    setShowBanModeModal(false);
                    setGachaModalTab("ban");
                  }}
                >
                  {t("draft.openGachaBanBtn")}
                </button>
              )}
              <button
                type="button"
                className="custom-btn btn-undo"
                onClick={() => setShowBanModeModal(false)}
              >
                {t("common.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL: SELECT BOSS ===== */}
      {showBossModal && (
        <div
          className="lc-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="boss-modal-title"
          onClick={() => setShowBossModal(false)}
        >
          <div className="lc-box" onClick={(e) => e.stopPropagation()}>
            <h3 id="boss-modal-title">{t("draft.bossModalTitle", { count: bossPick.length })}</h3>
            <div className="boss-grid">
              {BOSSES.map((b) => {
                const isActive = bossPick.some((x) => x.name === b.name);
                return (
                  <button
                    key={b.name}
                    type="button"
                    className={`boss-tile ${isActive ? "active" : ""}`}
                    onClick={() => toggleBossPick(b)}
                  >
                    <div className="boss-image">
                      <img src={resolveAssetUrl(b.image)} alt={b.name} />
                      <span className="boss-name">{b.name}</span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="lc-buttons">
              <button
                type="button"
                className="custom-btn btn-lock-safe"
                onClick={() => setShowBossModal(false)}
              >
                {t("draft.doneBtn")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL: BAN CHARACTERS ===== */}
      {showBanModal && (
        <div
          className="lc-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ban-char-title"
          onClick={() => setShowBanModal(false)}
        >
          <div className="lc-box" onClick={(e) => e.stopPropagation()}>
            <h3 id="ban-char-title">
              {banMode === "global"
                ? t("draft.globalBanListTitle", { count: bannedCharacters.length })
                : t("draft.teamBanListTitle")}
            </h3>

            <input
              className="lc-search"
              aria-label={t("draft.searchBanAria")}
              placeholder={t("draft.searchBanPlaceholder")}
              value={banSearch}
              onChange={(e) => setBanSearch(e.target.value)}
            />

            {banMode === "global" ? (
              <div className="lc-grid">
                {filteredBanCharacters.map((c) => {
                  const isActive = globalBanSet.has(c.characterName);
                  const isCapReached = !isActive && bannedCharacters.length >= 2;
                  return (
                    <button
                      key={c.characterName}
                      type="button"
                      className={`lc-tile ${isActive ? "active" : ""}`}
                      disabled={isCapReached}
                      style={{ opacity: isCapReached ? 0.35 : 1 }}
                      onClick={() => toggleGlobalBan(c)}
                    >
                      <img src={resolveAssetUrl(c.imageIcon)} alt={c.characterName} />
                      <span className="lc-cost-tag">E0 {Number(c.E0 ?? 0).toFixed(1)}</span>
                      <p>{c.characterName}</p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ overflowY: "auto", maxHeight: "56vh", display: "flex", flexDirection: "column", gap: "16px" }}>
                <div>
                  <p className="modal-desc" style={{ fontWeight: 700, marginBottom: "8px" }}>
                    {t("draft.teamBanListHeading", { team: team1, count: (teamBans.team1 || []).length })}
                  </p>
                  <div className="lc-grid" style={{ maxHeight: "none" }}>
                    {filteredBanCharacters.map((c) => {
                      const isActive = team1BanSet.has(c.characterName);
                      const canToggle = isAdmin || viewerTeam === "team1";
                      const disabled =
                        !canToggle || (!isActive && (teamBans.team1 || []).length >= 2);
                      return (
                        <button
                          key={`t1-${c.characterName}`}
                          type="button"
                          className={`lc-tile ${isActive ? "active" : ""}`}
                          disabled={disabled}
                          style={{ opacity: disabled && !isActive ? 0.35 : 1 }}
                          onClick={() => toggleTeamBan("team1", c)}
                        >
                          <img src={resolveAssetUrl(c.imageIcon)} alt={c.characterName} />
                          <p>{c.characterName}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="modal-desc" style={{ fontWeight: 700, marginBottom: "8px" }}>
                    {t("draft.teamBanListHeading", { team: team2, count: (teamBans.team2 || []).length })}
                  </p>
                  <div className="lc-grid" style={{ maxHeight: "none" }}>
                    {filteredBanCharacters.map((c) => {
                      const isActive = team2BanSet.has(c.characterName);
                      const canToggle = isAdmin || viewerTeam === "team2";
                      const disabled =
                        !canToggle || (!isActive && (teamBans.team2 || []).length >= 2);
                      return (
                        <button
                          key={`t2-${c.characterName}`}
                          type="button"
                          className={`lc-tile ${isActive ? "active" : ""}`}
                          disabled={disabled}
                          style={{ opacity: disabled && !isActive ? 0.35 : 1 }}
                          onClick={() => toggleTeamBan("team2", c)}
                        >
                          <img src={resolveAssetUrl(c.imageIcon)} alt={c.characterName} />
                          <p>{c.characterName}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="lc-buttons">
              {isAdmin && banMode === "global" && (
                <button
                  type="button"
                  className="custom-btn btn-gacha-wheel"
                  onMouseEnter={loadHostGachaModal}
                  onFocus={loadHostGachaModal}
                  onClick={() => {
                    setShowBanModal(false);
                    setGachaModalTab("ban");
                  }}
                >
                  {t("draft.openGachaBanBtn")}
                </button>
              )}
              <button
                type="button"
                className="custom-btn btn-lock-safe"
                onClick={() => setShowBanModal(false)}
              >
                {t("draft.doneBtn")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL: SELECT LIGHT CONE ===== */}
      {showLCModal && (
        <div
          className="lc-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lc-modal-title"
          onClick={() => setShowLCModal(false)}
        >
          <div className="lc-box" onClick={(e) => e.stopPropagation()}>
            <h3 id="lc-modal-title">
              {t("draft.lcModalTitle", {
                owner: slotOwnerName ? t("draft.lcModalOwnerPrefix", { name: slotOwnerName }) : "",
              })}
            </h3>

            <input
              className="lc-search"
              aria-label={t("draft.lcSearchAria")}
              placeholder={t("draft.lcSearchPlaceholder")}
              value={lcSearch}
              onChange={(e) => setLcSearch(e.target.value)}
            />

            <div className="lc-grid">
              <button
                type="button"
                className={`lc-tile blank ${
                  selectedLC?.lightConeName === "none" ? "active" : ""
                }`}
                onClick={() => setSelectedLC({ lightConeName: "none", imageUrl: "" })}
                onDoubleClick={() =>
                  applyLightConeToSlot({ lightConeName: "none", imageUrl: "" })
                }
              >
                <p>{t("draft.lcNoneTitle")}</p>
                <span className="lc-sub-owner">0.0 Cost</span>
              </button>

              {filteredLC.map((lc) => {
                const isSig = isSignatureLightCone(lc, slotOwnerName);
                const isSelected = selectedLC?.lightConeName === lc.lightConeName;
                const s1Cost = Number(lc.S1 ?? 0);

                return (
                  <button
                    key={`${lc.lightConeName}-${lc.characterName}`}
                    type="button"
                    className={`lc-tile ${isSelected ? "active" : ""}`}
                    onClick={() => setSelectedLC(lc)}
                    onDoubleClick={() => applyLightConeToSlot(lc)}
                  >
                    {isSig && <span className="lc-sig-badge">{t("common.signature")}</span>}
                    <span className="lc-cost-tag">S1 +{s1Cost.toFixed(1)}</span>
                    <img
                      src={resolveAssetUrl(lc.imageUrl)}
                      alt={lc.lightConeName || lc.characterName}
                      loading="lazy"
                    />
                    <p>{lc.lightConeName || lc.characterName}</p>
                    {lc.characterName && (
                      <span className="lc-sub-owner">{lc.characterName}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="lc-buttons">
              <button
                type="button"
                className="custom-btn btn-undo"
                onClick={() => setShowLCModal(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="custom-btn btn-confirm-primary"
                disabled={!selectedLC}
                onClick={() => applyLightConeToSlot(selectedLC)}
              >
                {t("draft.confirmAttachLc")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL: DESTRUCTIVE CONFIRMATIONS ===== */}
      {confirmDialog && (
        <div
          className="lc-modal"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          onClick={() => setConfirmDialog(null)}
        >
          <div className="lc-box compact-modal" onClick={(e) => e.stopPropagation()}>
            <h3 id="confirm-dialog-title">
              {confirmDialog === "reset"
                ? t("draft.confirmResetTitle")
                : t("draft.confirmCloseTitle")}
            </h3>
            <p className="modal-desc">
              {confirmDialog === "reset"
                ? t("draft.confirmResetDesc", { total: DRAFT_ORDER.length })
                : t("draft.confirmCloseDesc")}
            </p>
            <div className="lc-buttons">
              <button
                type="button"
                className="custom-btn btn-undo"
                onClick={() => setConfirmDialog(null)}
              >
                {t("draft.keepRoomBtn")}
              </button>
              {confirmDialog === "reset" ? (
                <button
                  type="button"
                  className="custom-btn btn-close-room"
                  onClick={executeResetRoom}
                >
                  {t("draft.confirmResetBtn")}
                </button>
              ) : (
                <button
                  type="button"
                  className="custom-btn btn-close-room"
                  onClick={executeCloseRoom}
                >
                  {t("draft.confirmCloseBtn")}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL: HOST GACHA WHEEL (LOCAL TO HOST FOR LIVESTREAM) ===== */}
      {isAdmin && gachaModalTab && (
        <Suspense fallback={null}>
          <HostGachaModal
            initialTab={gachaModalTab}
            characters={characters}
            team1Name={team1}
            team2Name={team2}
            teamBans={teamBans}
            onLoadGame1Picks={loadGame1Picks}
            onApplyTeamBans={applyGachaTeamBans}
            bosses={BOSSES}
            bannedCharacters={bannedCharacters}
            banMode={banMode}
            isLocked={isLocked}
            onApplyGlobalBans={applyGachaGlobalBans}
            onToggleSingleGlobalBan={toggleSingleGachaGlobalBan}
            onRemoveGlobalBan={removeSingleGachaGlobalBan}
            onApplyRemainingBosses={applyGachaBossPick}
            onClose={() => setGachaModalTab(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
