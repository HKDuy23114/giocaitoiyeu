import { useEffect, useMemo, useState } from "react";
import { onValue, ref, remove, update } from "firebase/database";
import { Link, useNavigate } from "react-router-dom";
import { db } from "../firebase";
import DiscordLoginButton from "../components/DiscordLoginButton";
import LanguageToggleButton from "../components/LanguageToggleButton";
import ThemeToggleButton from "../components/ThemeToggleButton";
import { useDiscordAuth } from "../context/useDiscordAuth";
import { useLanguage } from "../context/LanguageContext";
import {
  getDiscordUserPlayingTeam,
  isDiscordRoomCreator,
  isDiscordUserAllowedInRoom,
  isDiscordUserInPlayingTeams,
  isOfficialHostDiscord,
} from "../utils/discordAuth";
import {
  encodeRoleParam,
  hashRoomPassword,
  isRoomSessionAuthorized,
  saveRoomSessionAuth,
} from "../utils/roomPassword";
import {
  fetchTournamentTeams,
  getCachedTournamentTeams,
} from "../utils/teamSheet";
import "../styles/rooms.css";

function formatDateTime(ts, lang = "vi") {
  if (!ts) return "—";
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(lang === "en" ? "en-US" : "vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  });
}


function getRoomCreatorInfo(room) {
  if (!room) return null;
  const fallbackAllowed =
    room.creatorDiscordId && room.allowedDiscordIds
      ? room.allowedDiscordIds[room.creatorDiscordId]
      : null;
  const name =
    room.creatorDisplayName ||
    room.creatorName ||
    fallbackAllowed?.displayName ||
    fallbackAllowed?.username ||
    (room.creatorDiscordId ? `ID ${String(room.creatorDiscordId).slice(-6)}` : "");
  if (!name) return null;
  return {
    name,
    username: room.creatorUsername || fallbackAllowed?.username || "",
    avatarUrl: room.creatorAvatarUrl || fallbackAllowed?.avatarUrl || "",
  };
}

function getRoomStatus(room, t) {
  const draftCount = Array.isArray(room.draft) ? room.draft.length : 0;
  if (room.matchResult?.isFinalized) {
    return { key: "finalized", label: t("rooms.statusFinalized"), tone: "finalized", sub: t("rooms.turnsProgress", { done: 22 }) };
  }
  if (draftCount >= 22) {
    return { key: "locked", label: t("rooms.statusDraftDone"), tone: "paused", sub: t("rooms.statusWaitingCycle") };
  }
  if (room.locked) {
    return { key: "locked", label: t("rooms.statusLocked"), tone: "paused", sub: t("rooms.turnsProgress", { done: draftCount }) };
  }
  if (draftCount === 0) {
    return { key: "drafting", label: t("rooms.statusWaitingStart"), tone: "live", sub: t("rooms.turnsProgress", { done: 0 }) };
  }
  return { key: "drafting", label: t("rooms.statusDrafting"), tone: "live", sub: t("rooms.turnsProgress", { done: draftCount }) };
}

export default function RoomsPage() {
  const navigate = useNavigate();
  const { user: discordUser } = useDiscordAuth();
  const { lang, t } = useLanguage();
  const [rooms, setRooms] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [joinTarget, setJoinTarget] = useState(null);
  const [selectedRole, setSelectedRole] = useState("host");
  const [passwordInput, setPasswordInput] = useState("");
  const [joinError, setJoinError] = useState("");
  const [sheetTeams, setSheetTeams] = useState(() => getCachedTournamentTeams());
  const [officialHostsMap, setOfficialHostsMap] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [privacyTarget, setPrivacyTarget] = useState(null);
  const [isUpdatingPrivacy, setIsUpdatingPrivacy] = useState(false);
  const [privacyError, setPrivacyError] = useState("");

  useEffect(() => {
    document.title = t("rooms.docTitle");
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    fetchTournamentTeams(controller.signal)
      .then((list) => {
        setSheetTeams(list);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const hostsRef = ref(db, "config/officialHosts");
    const unsub = onValue(hostsRef, (snap) => {
      const val = snap.val();
      setOfficialHostsMap(val && typeof val === "object" ? val : null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const roomsRef = ref(db, "rooms");
    const unsub = onValue(
      roomsRef,
      (snapshot) => {
        const val = snapshot.val() || {};
        const list = Object.entries(val).map(([roomID, data]) => ({
          roomID,
          ...(data || {}),
        }));
        list.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        setRooms(list);
        setIsLoading(false);
      },
      () => {
        setIsLoading(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (joinTarget) setJoinTarget(null);
        if (deleteTarget && !isDeleting) setDeleteTarget(null);
        if (privacyTarget && !isUpdatingPrivacy) setPrivacyTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [joinTarget, deleteTarget, isDeleting, privacyTarget, isUpdatingPrivacy]);

  const visibleRooms = useMemo(() => {
    return rooms.filter((room) => {
      if (room.isPrivate && !isDiscordRoomCreator(discordUser, room)) {
        return false;
      }
      return true;
    });
  }, [rooms, discordUser]);

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleRooms.filter((room) => {
      const status = getRoomStatus(room, t);
      if (statusFilter !== "all" && status.key !== statusFilter) return false;
      if (!q) return true;
      const t1 = (room.team1Name || "").toLowerCase();
      const t2 = (room.team2Name || "").toLowerCase();
      const id = (room.roomID || "").toLowerCase();
      const creator = (getRoomCreatorInfo(room)?.name || "").toLowerCase();
      return t1.includes(q) || t2.includes(q) || id.includes(q) || creator.includes(q);
    });
  }, [visibleRooms, search, statusFilter, t]);

  const buildDraftUrl = (room, encodedRole = "") => {
    const t1 = encodeURIComponent(room.team1Name || t("common.team1Default"));
    const t2 = encodeURIComponent(room.team2Name || t("common.team2Default"));
    const base = `/draft?room=${encodeURIComponent(room.roomID)}&team1=${t1}&team2=${t2}`;
    if (!encodedRole) return base;
    return `${base}&r=${encodeURIComponent(encodedRole)}`;
  };

  const isOfficialHost = isOfficialHostDiscord(discordUser, officialHostsMap);

  const canDeleteRoom = (room) => {
    if (!room) return false;
    if (isOfficialHost) return true;
    return Boolean(room.isPrivate) && isDiscordRoomCreator(discordUser, room);
  };

  const canTogglePrivacy = (room) => {
    if (!room) return false;
    return isOfficialHost || isDiscordRoomCreator(discordUser, room);
  };

  const openPrivacyModal = (room) => {
    if (!canTogglePrivacy(room)) return;
    setPrivacyTarget(room);
    setPrivacyError("");
  };

  const handleConfirmPrivacy = async () => {
    if (!privacyTarget || !canTogglePrivacy(privacyTarget) || isUpdatingPrivacy) return;
    setIsUpdatingPrivacy(true);
    setPrivacyError("");
    try {
      await update(ref(db, `rooms/${privacyTarget.roomID}`), {
        isPrivate: !privacyTarget.isPrivate,
      });
      setPrivacyTarget(null);
    } catch (err) {
      setPrivacyError(err?.message || t("rooms.privacyUpdateError"));
    } finally {
      setIsUpdatingPrivacy(false);
    }
  };

  const openDeleteModal = (room) => {
    setDeleteTarget(room);
    setDeleteError("");
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canDeleteRoom(deleteTarget) || isDeleting) return;
    setIsDeleting(true);
    setDeleteError("");
    try {
      await remove(ref(db, `rooms/${deleteTarget.roomID}`));
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err?.message || t("rooms.deleteError"));
    } finally {
      setIsDeleting(false);
    }
  };

  const activeJoinTarget = discordUser?.id ? joinTarget : null;

  const openJoinModal = (room) => {
    if (!discordUser?.id) return;
    const matchedTeam = getDiscordUserPlayingTeam(discordUser, room, sheetTeams);
    setJoinTarget(room);
    setSelectedRole(matchedTeam || "host");
    setPasswordInput("");
    setJoinError("");
  };

  const handleConfirmJoin = async (e) => {
    e.preventDefault();
    if (!activeJoinTarget) return;
    if (selectedRole !== "spectator" && !discordUser?.id) {
      setJoinError(t("rooms.discordRequiredJoin"));
      return;
    }

    const expectedHash = (activeJoinTarget.passwordHash || "").trim();
    const legacyPlain = (activeJoinTarget.password || "").trim();
    const expectedSecret = expectedHash || legacyPlain;

    if (expectedSecret && selectedRole !== "spectator") {
      const preAllowedByDiscord = isDiscordUserAllowedInRoom(
        discordUser,
        activeJoinTarget,
        sheetTeams
      );
      if (
        !preAllowedByDiscord &&
        !isRoomSessionAuthorized(
          activeJoinTarget.roomID,
          expectedSecret,
          discordUser?.id
        )
      ) {
        const typed = passwordInput.trim();
        let matched = false;
        if (expectedHash) {
          const typedHash = await hashRoomPassword(activeJoinTarget.roomID, typed);
          matched = typedHash === expectedHash;
        } else if (legacyPlain) {
          matched = typed === legacyPlain;
        }
        if (!matched) {
          setJoinError(t("rooms.wrongPassword"));
          return;
        }
        saveRoomSessionAuth(
          activeJoinTarget.roomID,
          expectedSecret,
          discordUser?.id
        );
        if (discordUser?.id) {
          update(ref(db, `rooms/${activeJoinTarget.roomID}/allowedDiscordIds/${discordUser.id}`), {
            id: discordUser.id,
            displayName: discordUser.displayName,
            username: discordUser.username,
            avatarUrl: discordUser.avatarUrl,
            role: selectedRole,
            addedAt: Date.now(),
          }).catch(() => {});
        }
      }
    }

    const encodedRole =
      selectedRole === "spectator"
        ? ""
        : await encodeRoleParam(activeJoinTarget.roomID, selectedRole);
    const url = buildDraftUrl(activeJoinTarget, encodedRole);
    setJoinTarget(null);
    navigate(url);
  };

  const targetSecret = activeJoinTarget?.passwordHash || activeJoinTarget?.password || "";
  const targetHasPassword = Boolean(targetSecret);
  const isTargetInPlayingTeams = Boolean(
    activeJoinTarget && isDiscordUserInPlayingTeams(discordUser, activeJoinTarget, sheetTeams)
  );
  const isTargetDiscordAllowed = Boolean(
    activeJoinTarget && isDiscordUserAllowedInRoom(discordUser, activeJoinTarget, sheetTeams)
  );
  const isTargetPreAuthorized =
    targetHasPassword &&
    activeJoinTarget &&
    (isTargetDiscordAllowed ||
      isRoomSessionAuthorized(activeJoinTarget.roomID, targetSecret, discordUser?.id));
  const needsPasswordPrompt =
    targetHasPassword && selectedRole !== "spectator" && !isTargetPreAuthorized;

  return (
    <div className="rooms-page">
      <header className="rooms-topbar">
        <div className="rooms-topbar-left">
          <h1 className="rooms-title">{t("rooms.title")}</h1>
          <span className="rooms-count-pill">{t("rooms.countPill", { count: visibleRooms.length })}</span>
        </div>

        <nav className="rooms-nav-links" aria-label={t("home.toolsNavAria")}>
          <LanguageToggleButton compact />
          <ThemeToggleButton compact />
          <DiscordLoginButton compact />
          <Link to="/" className="rooms-nav-btn primary">
            {t("rooms.createNewRoom")}
          </Link>
          <Link to="/history" className="rooms-nav-btn">
            {t("common.history")}
          </Link>
          <Link to="/calculator" className="rooms-nav-btn">
            {t("common.calculator")}
          </Link>
          <Link to="/data" className="rooms-nav-btn">
            {t("common.balanceSheet")}
          </Link>
        </nav>
      </header>

      <div className="rooms-toolbar">
        <input
          type="search"
          className="rooms-search-input"
          placeholder={t("rooms.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t("rooms.searchAria")}
        />

        <div className="rooms-filter-group" role="group" aria-label={t("rooms.filterAria")}>
          {[
            { id: "all", label: t("rooms.filterAll") },
            { id: "drafting", label: t("rooms.filterDrafting") },
            { id: "locked", label: t("rooms.filterLocked") },
            { id: "finalized", label: t("rooms.filterFinalized") },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`rooms-filter-btn ${statusFilter === tab.id ? "active" : ""}`}
              onClick={() => setStatusFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <main className="rooms-list-surface">
        {isLoading ? (
          <div className="rooms-empty">
            <p>{t("rooms.loadingRooms")}</p>
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="rooms-empty">
            <h2>
              {rooms.length === 0
                ? t("rooms.emptyTitleNone")
                : t("rooms.emptyTitleFilter")}
            </h2>
            <p>
              {rooms.length === 0
                ? t("rooms.emptyDescNone")
                : t("rooms.emptyDescFilter")}
            </p>
            <Link to="/" className="rooms-action-btn primary">
              {t("rooms.emptyBackHome")}
            </Link>
          </div>
        ) : (
          filteredRooms.map((room) => {
            const status = getRoomStatus(room, t);
            const hasPassword = Boolean(room.passwordHash || room.password);
            const creatorInfo = getRoomCreatorInfo(room);
            const bosses = Array.isArray(room.bossPick)
              ? room.bossPick.map((b) => b?.name).filter(Boolean)
              : [];

            return (
              <div key={room.roomID} className="rooms-row">
                <div className="rooms-meta-col">
                  <span className="rooms-id-code">#{room.roomID.slice(-6)}</span>
                  <span className="rooms-time">{formatDateTime(room.createdAt, lang)}</span>
                </div>

                <div className="rooms-matchup-col">
                  <div className="rooms-teams-line">
                    <span className="rooms-team-1">{room.team1Name || t("common.team1Default")}</span>
                    <span className="rooms-vs">vs</span>
                    <span className="rooms-team-2">{room.team2Name || t("common.team2Default")}</span>
                  </div>
                  <div className="rooms-badges-line">
                    {hasPassword && (
                      <span className="rooms-badge locked-pass">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        {t("rooms.hasPassword")}
                      </span>
                    )}

                    <span className={`rooms-badge ${room.isPrivate ? "private-badge" : "public-badge"}`}>
                      {room.isPrivate ? "Private" : "Public"}
                    </span>

                    {creatorInfo && (
                      <span
                        className="rooms-badge creator"
                        title={creatorInfo.username ? `@${creatorInfo.username}` : undefined}
                      >
                        {creatorInfo.avatarUrl && (
                          <img
                            src={creatorInfo.avatarUrl}
                            alt=""
                            className="rooms-creator-avatar"
                          />
                        )}
                        <span>
                          {t("rooms.creatorPrefix")} <strong>{creatorInfo.name}</strong>
                        </span>
                      </span>
                    )}

                    {bosses.length > 0 && (
                      <span className="rooms-badge boss">Boss: {bosses.join(" / ")}</span>
                    )}
                  </div>
                </div>

                <div className="rooms-status-col">
                  <span className={`rooms-status-tag ${status.tone}`}>{status.label}</span>
                  <span className="rooms-status-sub">{status.sub}</span>
                </div>

                <div className="rooms-actions-col">
                  {canTogglePrivacy(room) && (
                    <button
                      type="button"
                      className="rooms-action-btn"
                      onClick={() => openPrivacyModal(room)}
                      title={
                        room.isPrivate
                          ? t("rooms.setPublicTitle")
                          : t("rooms.setPrivateTitle")
                      }
                    >
                      {room.isPrivate ? t("rooms.setPublic") : t("rooms.setPrivate")}
                    </button>
                  )}
                  {canDeleteRoom(room) && (
                    <button
                      type="button"
                      className="rooms-action-btn danger"
                      onClick={() => openDeleteModal(room)}
                    >
                      {t("rooms.deleteRoom")}
                    </button>
                  )}
                  <Link
                    to={buildDraftUrl(room)}
                    className="rooms-action-btn"
                  >
                    {t("rooms.watchStream")}
                  </Link>
                  {Boolean(discordUser?.id) && (
                    <button
                      type="button"
                      className="rooms-action-btn primary"
                      onClick={() => openJoinModal(room)}
                    >
                      {t("rooms.joinRoom")}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </main>

      {privacyTarget && (
        <div
          className="rooms-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="privacy-modal-title"
          onClick={() => {
            if (!isUpdatingPrivacy) setPrivacyTarget(null);
          }}
        >
          <div className="rooms-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="rooms-modal-header">
              <div>
                <h2 id="privacy-modal-title" className="rooms-modal-title">
                  {privacyTarget.isPrivate
                    ? t("rooms.privacyModalTitlePublic", { id: privacyTarget.roomID.slice(-6) })
                    : t("rooms.privacyModalTitlePrivate", { id: privacyTarget.roomID.slice(-6) })}
                </h2>
                <div style={{ fontSize: "13px", color: "var(--text-secondary)", marginTop: "4px" }}>
                  {privacyTarget.team1Name || t("common.team1Default")} vs {privacyTarget.team2Name || t("common.team2Default")}
                </div>
              </div>
              <button
                type="button"
                className="rooms-modal-close"
                disabled={isUpdatingPrivacy}
                onClick={() => setPrivacyTarget(null)}
                aria-label={t("common.closeDialog")}
              >
                ✕
              </button>
            </div>

            <p style={{ margin: 0, fontSize: "14px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
              {privacyTarget.isPrivate
                ? t("rooms.privacyModalDescPublic")
                : t("rooms.privacyModalDescPrivate")}
            </p>

            {privacyError && <div className="rooms-modal-error">{privacyError}</div>}

            <div className="rooms-modal-footer">
              <button
                type="button"
                className="rooms-action-btn"
                disabled={isUpdatingPrivacy}
                onClick={() => setPrivacyTarget(null)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="rooms-action-btn primary"
                disabled={isUpdatingPrivacy}
                onClick={handleConfirmPrivacy}
              >
                {isUpdatingPrivacy
                  ? t("rooms.privacyUpdating")
                  : privacyTarget.isPrivate
                  ? t("rooms.privacyConfirmPublic")
                  : t("rooms.privacyConfirmPrivate")}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="rooms-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
          onClick={() => {
            if (!isDeleting) setDeleteTarget(null);
          }}
        >
          <div className="rooms-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="rooms-modal-header">
              <div>
                <h2 id="delete-modal-title" className="rooms-modal-title">
                  {t("rooms.deleteModalTitle", { id: deleteTarget.roomID.slice(-6) })}
                </h2>
                <div style={{ fontSize: "13px", color: "var(--text-secondary)", marginTop: "4px" }}>
                  {deleteTarget.team1Name || t("common.team1Default")} vs {deleteTarget.team2Name || t("common.team2Default")}
                </div>
              </div>
              <button
                type="button"
                className="rooms-modal-close"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                aria-label={t("common.closeDialog")}
              >
                ✕
              </button>
            </div>

            <p style={{ margin: 0, fontSize: "14px", color: "var(--text-secondary)", lineHeight: 1.5 }}>
              {t("rooms.deleteModalDesc")}
            </p>

            {deleteError && <div className="rooms-modal-error">{deleteError}</div>}

            <div className="rooms-modal-footer">
              <button
                type="button"
                className="rooms-action-btn"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="rooms-action-btn danger solid"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
              >
                {isDeleting ? t("rooms.deleting") : t("rooms.confirmDelete")}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeJoinTarget && (
        <div
          className="rooms-modal-backdrop"
          onClick={() => setJoinTarget(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-modal-title"
        >
          <form
            className="rooms-modal-box"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmJoin}
          >
            <div className="rooms-modal-header">
              <div>
                <h2 id="join-modal-title" className="rooms-modal-title">
                  {t("rooms.joinModalTitle", { id: activeJoinTarget.roomID.slice(-6) })}
                </h2>
                <div style={{ fontSize: "13px", color: "var(--text-secondary)", marginTop: "4px" }}>
                  {activeJoinTarget.team1Name || t("common.team1Default")} vs {activeJoinTarget.team2Name || t("common.team2Default")}
                </div>
              </div>
              <button
                type="button"
                className="rooms-modal-close"
                onClick={() => setJoinTarget(null)}
                aria-label={t("common.closeDialog")}
              >
                ✕
              </button>
            </div>

            <div className="rooms-role-grid">
              {[
                { id: "host", title: t("rooms.roleHostTitle"), sub: t("rooms.roleHostSub") },
                { id: "team1", title: activeJoinTarget.team1Name || t("common.team1Default"), sub: t("rooms.roleTeam1Sub") },
                { id: "team2", title: activeJoinTarget.team2Name || t("common.team2Default"), sub: t("rooms.roleTeam2Sub") },
                { id: "spectator", title: t("rooms.roleSpectatorTitle"), sub: t("rooms.roleSpectatorSub") },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`rooms-role-option ${selectedRole === item.id ? "active" : ""}`}
                  onClick={() => {
                    setSelectedRole(item.id);
                    setJoinError("");
                  }}
                >
                  <span>{item.title}</span>
                  <span className="rooms-role-sub">{item.sub}</span>
                </button>
              ))}
            </div>

            {needsPasswordPrompt && (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <div style={{ fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.45 }}>
                  {t("rooms.notInPlayingTeamsHint")}
                </div>
                <label
                  htmlFor="join-room-password"
                  style={{ fontSize: "13px", fontWeight: 600, color: "var(--text-secondary)" }}
                >
                  {t("rooms.roomPasswordLabel")}
                </label>
                <input
                  id="join-room-password"
                  type="password"
                  className="rooms-search-input"
                  style={{ maxWidth: "none" }}
                  placeholder={t("rooms.roomPasswordPlaceholder")}
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    if (joinError) setJoinError("");
                  }}
                  autoFocus
                />
              </div>
            )}

            {targetHasPassword && selectedRole !== "spectator" && isTargetDiscordAllowed && (
              <div
                style={{
                  fontSize: "12.5px",
                  color: "var(--status-success-text)",
                  background: "rgba(22, 101, 52, 0.35)",
                  border: "1px solid rgba(74, 222, 128, 0.4)",
                  borderRadius: "8px",
                  padding: "8px 10px",
                }}
              >
                {t("rooms.discordBypassPrefix")}
                <strong>{discordUser?.displayName}</strong>
                {isTargetInPlayingTeams
                  ? t("rooms.playingTeamBypassSuffix")
                  : t("rooms.discordBypassSuffix")}
              </div>
            )}

            {joinError && <div className="rooms-modal-error">{joinError}</div>}

            <div className="rooms-modal-footer">
              <button
                type="button"
                className="rooms-action-btn"
                onClick={() => setJoinTarget(null)}
              >
                {t("common.cancel")}
              </button>
              <button type="submit" className="rooms-action-btn primary">
                {t("rooms.confirmJoin")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
