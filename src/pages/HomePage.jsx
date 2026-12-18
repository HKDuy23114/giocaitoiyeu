import { lazy, Suspense, useEffect, useId, useMemo, useState } from "react";
import { onValue, ref, set } from "firebase/database";
import { db } from "../firebase";
import { Link } from "react-router-dom";
import DiscordLoginButton from "../components/DiscordLoginButton";
import { useLanguage } from "../context/LanguageContext";
import { useDiscordAuth } from "../context/useDiscordAuth";
import { isOfficialHostDiscord } from "../utils/discordAuth";
import {
  generateRoleToken,
  hashRoleToken,
  hashRoomPassword,
  saveCreatedRoomLinks,
  saveRoomSessionAuth,
} from "../utils/roomPassword";
import {
  fetchTournamentTeams,
  findTournamentTeam,
  getCachedTournamentTeams,
} from "../utils/teamSheet";
import { CURRENT_DRAFT_FORMAT } from "../utils/draftFormat";
import "../styles/home.css";

const loadSideSpinModal = () => import("../components/SideSpinModal");
const SideSpinModal = lazy(loadSideSpinModal);

function TeamNameField({
  id,
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  teams,
  teamsLoading,
  otherTeamName,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listboxId = useId();
  const { t } = useLanguage();

  const filteredTeams = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (team) =>
        team.name.toLowerCase().includes(q) ||
        team.members.some((m) => m.toLowerCase().includes(q))
    );
  }, [teams, value]);

  const showDropdown =
    isOpen && (filteredTeams.length > 0 || (teamsLoading && !value.trim()));

  const selectTeam = (teamName) => {
    onChange(teamName);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      if (!isOpen) setIsOpen(true);
      if (filteredTeams.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % filteredTeams.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      if (isOpen && filteredTeams.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) =>
          prev <= 0 ? filteredTeams.length - 1 : prev - 1
        );
      }
      return;
    }

    if (e.key === "Escape") {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (e.key === "Enter") {
      if (isOpen && activeIndex >= 0 && filteredTeams[activeIndex]) {
        e.preventDefault();
        selectTeam(filteredTeams[activeIndex].name);
        return;
      }
      onSubmit();
    }
  };

  const normalizedOther = otherTeamName.trim().toLowerCase();

  return (
    <div className="home-field">
      <label htmlFor={id}>{label}</label>
      <div className="home-combobox">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-activedescendant={
            showDropdown && activeIndex >= 0
              ? `${listboxId}-opt-${activeIndex}`
              : undefined
          }
          autoComplete="off"
          className="home-input"
          placeholder={placeholder}
          value={value}
          onFocus={() => {
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onBlur={() => {
            setIsOpen(false);
            setActiveIndex(-1);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
        />

        {showDropdown && (
          <ul
            id={listboxId}
            role="listbox"
            className="home-team-dropdown"
            aria-label={t("home.teamListAria", { label })}
          >
            {teamsLoading && filteredTeams.length === 0 ? (
              <li className="home-team-option-status">
                {t("home.loadingTeams")}
              </li>
            ) : (
              filteredTeams.map((team, index) => {
                const isSelected =
                  value.trim().toLowerCase() === team.name.toLowerCase();
                const isOtherTeam =
                  normalizedOther &&
                  normalizedOther === team.name.toLowerCase();
                const isActive = index === activeIndex;

                return (
                  <li
                    key={team.name}
                    id={`${listboxId}-opt-${index}`}
                    role="option"
                    aria-selected={isSelected}
                    className={`home-team-option ${isActive ? "is-active" : ""} ${
                      isSelected ? "is-selected" : ""
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectTeam(team.name);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    <div className="home-team-option-main">
                      <span className="home-team-option-name">{team.name}</span>
                      {isOtherTeam && (
                        <span className="home-team-option-tag">
                          {t("home.selectedOtherSide")}
                        </span>
                      )}
                    </div>
                    {team.members.length > 0 && (
                      <span className="home-team-option-members">
                        {team.members.join(" · ")}
                      </span>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function HomePage() {
  const [links, setLinks] = useState(null);
  const [team1Name, setTeam1Name] = useState("");
  const [team2Name, setTeam2Name] = useState("");
  const [sheetTeams, setSheetTeams] = useState(() => getCachedTournamentTeams());
  const [teamsLoading, setTeamsLoading] = useState(true);
  const { user: discordUser } = useDiscordAuth();
  const { t } = useLanguage();
  const [usePassword, setUsePassword] = useState(false);
  const [isPrivate, setIsPrivate] = useState(true);
  const [createError, setCreateError] = useState("");
  const [createWarning, setCreateWarning] = useState("");
  const [firstLockTeam, setFirstLockTeam] = useState("");
  const [roomPassword, setRoomPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [copiedRole, setCopiedRole] = useState("");

  useEffect(() => {
    document.title = t("home.docTitle");
  }, [t]);

  useEffect(() => {
    let cancelled = false;
    fetchTournamentTeams()
      .then((teams) => {
        if (!cancelled && Array.isArray(teams) && teams.length > 0) {
          setSheetTeams(teams);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTeamsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const [officialHostsMap, setOfficialHostsMap] = useState(null);

  useEffect(() => {
    const hostsRef = ref(db, "config/officialHosts");
    const unsub = onValue(hostsRef, (snap) => {
      const val = snap.val();
      setOfficialHostsMap(val && typeof val === "object" ? val : null);
    });
    return () => unsub();
  }, []);

  const [pendingRoomDraft, setPendingRoomDraft] = useState(null);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  const createRoom = async () => {
    setCreateError("");
    setCreateWarning("");
    if (!discordUser?.id) {
      setCreateError(t("home.discordRequiredError"));
      return;
    }
    if (firstLockTeam !== "team1" && firstLockTeam !== "team2") {
      setCreateWarning(t("home.firstLockRequiredWarning"));
      return;
    }

    const isOfficial = isOfficialHostDiscord(discordUser, officialHostsMap);
    if (!isOfficial) {
      try {
        const lastCreated = Number(localStorage.getItem("hsr_last_room_created_at") || 0);
        const remainingMs = 30000 - (Date.now() - lastCreated);
        if (remainingMs > 0) {
          setCreateError(
            t("home.createCooldownError", { seconds: Math.ceil(remainingMs / 1000) })
          );
          return;
        }
      } catch {
        // Ignore storage errors
      }
    }
    setPendingRoomDraft({
      team1Name: team1Name.trim() || t("common.team1Default"),
      team2Name: team2Name.trim() || t("common.team2Default"),
    });
  };

  const finalizeCreateRoom = async (cleanT1, cleanT2) => {
    if (isCreatingRoom) return;
    setIsCreatingRoom(true);
    try {
      await buildAndSaveRoom(cleanT1, cleanT2);
      setPendingRoomDraft(null);
    } catch {
      setCreateError(t("home.discordRequiredError"));
      setPendingRoomDraft(null);
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const buildAndSaveRoom = async (cleanT1, cleanT2) => {
    const cleanPass = usePassword ? roomPassword.trim() : "";

    const roomID =
      Date.now().toString(36) + Math.random().toString(36).substring(2, 8);

    const hostToken = generateRoleToken();
    const team1Token = generateRoleToken();
    const team2Token = generateRoleToken();

    const [hostTokenHash, team1TokenHash, team2TokenHash] = await Promise.all([
      hashRoleToken(roomID, "host", hostToken),
      hashRoleToken(roomID, "team1", team1Token),
      hashRoleToken(roomID, "team2", team2Token),
    ]);

    const baseQuery = `room=${roomID}&team1=${encodeURIComponent(
      cleanT1
    )}&team2=${encodeURIComponent(cleanT2)}`;

    const hostLink = `${window.location.origin}/draft?${baseQuery}&token=${hostToken}`;
    const team1Link = `${window.location.origin}/draft?${baseQuery}&token=${team1Token}`;
    const team2Link = `${window.location.origin}/draft?${baseQuery}&token=${team2Token}`;
    const streamLink = `${window.location.origin}/draft?${baseQuery}`;

    const allowedDiscordIds = {};
    if (discordUser?.id) {
      allowedDiscordIds[discordUser.id] = {
        id: discordUser.id,
        displayName: discordUser.displayName,
        username: discordUser.username,
        avatarUrl: discordUser.avatarUrl,
        role: "host",
        addedAt: Date.now(),
      };
    }

    const matchedTeam1 = findTournamentTeam(sheetTeams, cleanT1);
    const matchedTeam2 = findTournamentTeam(sheetTeams, cleanT2);

    const roomPayload = {
      draft: [],
      draftFormat: CURRENT_DRAFT_FORMAT,
      team1Name: cleanT1,
      team2Name: cleanT2,
      createdAt: Date.now(),
      isPrivate: Boolean(isPrivate),
      lineupFirstLockTeam: firstLockTeam,
      creatorName:
        discordUser?.displayName || discordUser?.username || "Discord User",
      roleTokenHashes: {
        host: hostTokenHash,
        team1: team1TokenHash,
        team2: team2TokenHash,
      },
    };
    if (matchedTeam1?.members?.length > 0) {
      roomPayload.team1Members = matchedTeam1.members;
    }
    if (matchedTeam2?.members?.length > 0) {
      roomPayload.team2Members = matchedTeam2.members;
    }
    if (discordUser?.id) {
      roomPayload.creatorDiscordId = discordUser.id;
      roomPayload.creatorDisplayName =
        discordUser.displayName || discordUser.username || "Discord User";
      roomPayload.creatorUsername = discordUser.username || "";
      roomPayload.creatorAvatarUrl = discordUser.avatarUrl || "";
    }
    if (Object.keys(allowedDiscordIds).length > 0) {
      roomPayload.allowedDiscordIds = allowedDiscordIds;
    }
    if (cleanPass) {
      const passHash = await hashRoomPassword(roomID, cleanPass);
      roomPayload.passwordHash = passHash;
      saveRoomSessionAuth(roomID, passHash, discordUser?.id);
    }

    set(ref(db, "rooms/" + roomID), roomPayload);
    try {
      localStorage.setItem("hsr_last_room_created_at", String(Date.now()));
    } catch {
      // Ignore storage errors
    }

    saveCreatedRoomLinks(roomID, {
      host: hostLink,
      team1: team1Link,
      team2: team2Link,
      stream: streamLink,
    });

    setLinks({
      roomID,
      team1Name: cleanT1,
      team2Name: cleanT2,
      hasPassword: Boolean(cleanPass),
      isPrivate: Boolean(isPrivate),
      lineupFirstLockTeam: firstLockTeam,
      creatorName:
        discordUser?.displayName || discordUser?.username || "Discord User",
      host: hostLink,
      team1: team1Link,
      team2: team2Link,
      stream: streamLink,
    });
  };

  const copyText = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedRole(key);
    setTimeout(() => {
      setCopiedRole("");
    }, 1800);
  };

  const copyAllLinksBundle = () => {
    if (!links) return;
    const bundle = [
      t("home.bundleHeader", { t1: links.team1Name, t2: links.team2Name }),
      `- ${t("home.roleHost")}: ${links.host}`,
      `- ${links.team1Name}: ${links.team1}`,
      `- ${links.team2Name}: ${links.team2}`,
      `- ${t("home.bundleSpectator")}: ${links.stream}`,
    ].join("\n");
    copyText(bundle, "all");
  };

  return (
    <div className="home-page">
      <div className="home-shell">
        <header className="home-hero-header">
          <div className="home-title-row">
            <div className="home-brand-lockup">
              <span className="home-brand-mark" aria-hidden="true" />
              <h1 className="home-title">{t("common.brandName")}</h1>
            </div>
            <span className="home-edition-badge">{t("home.editionBadge")}</span>

          </div>
          <p className="home-subtitle">
            {t("home.subtitlePrefix")}
            <strong>{t("home.subtitleHighlight")}</strong>
            {t("home.subtitleMid")}
            <strong>{t("common.brandName")}</strong>.
          </p>
        </header>

        <main className="home-grid">
          {/* LEFT: TOURNAMENT ROOM MANAGEMENT */}
          <section className="home-left-col" aria-labelledby="room-col-heading">
            <h2 id="room-col-heading" className="home-tools-heading">
              {t("home.createRoomHeading")}
            </h2>
            <div className="home-room-panel" aria-labelledby="room-panel-title">
            <div>
              <h2 id="room-panel-title" className="home-panel-heading">
                {t("home.officialRoomTitle")}
              </h2>
              <p className="home-panel-desc">
                {t("home.officialRoomDesc")}
              </p>
            </div>

            {!links && (
              <div className="home-form-stack">
                <div className="home-team-inputs">
                  <TeamNameField
                    id="team1-input"
                    label={t("home.team1Label")}
                    placeholder={t("home.team1Placeholder")}
                    value={team1Name}
                    onChange={setTeam1Name}
                    onSubmit={createRoom}
                    teams={sheetTeams}
                    teamsLoading={teamsLoading}
                    otherTeamName={team2Name}
                  />

                  <TeamNameField
                    id="team2-input"
                    label={t("home.team2Label")}
                    placeholder={t("home.team2Placeholder")}
                    value={team2Name}
                    onChange={setTeam2Name}
                    onSubmit={createRoom}
                    teams={sheetTeams}
                    teamsLoading={teamsLoading}
                    otherTeamName={team1Name}
                  />
                </div>

                <div className="home-field">
                  <div className="home-switch-row">
                    <span className="home-switch-label">{t("home.setPasswordLabel")}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={usePassword}
                      className={`home-switch-btn ${usePassword ? "is-on" : ""}`}
                      onClick={() => {
                        setUsePassword((prev) => {
                          if (prev) {
                            setRoomPassword("");
                            setShowPassword(false);
                          }
                          return !prev;
                        });
                      }}
                    >
                      <span className="home-switch-track" aria-hidden="true">
                        <span className="home-switch-thumb" />
                      </span>
                      <span className="home-switch-text">
                        {usePassword ? "ON" : "OFF"}
                      </span>
                    </button>
                  </div>

                  {usePassword && (
                    <div className="home-password-wrap">
                      <input
                        id="room-password-input"
                        type={showPassword ? "text" : "password"}
                        className="home-input"
                        placeholder={t("home.passwordPlaceholder")}
                        value={roomPassword}
                        onChange={(e) => setRoomPassword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") createRoom();
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="home-password-toggle"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? t("home.hidePassword") : t("home.showPassword")}
                      >
                        {showPassword ? t("home.hide") : t("home.show")}
                      </button>
                    </div>
                  )}

                  <div className="home-switch-row" style={{ marginTop: "6px" }}>
                    <span className="home-switch-label">
                      {t("home.publicRoomLabel", {
                        state: isPrivate ? t("home.statePrivate") : t("home.statePublic"),
                      })}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!isPrivate}
                      className={`home-switch-btn ${!isPrivate ? "is-on" : ""}`}
                      onClick={() => {
                        setCreateError("");
                        setIsPrivate((prev) => !prev);
                      }}
                    >
                      <span className="home-switch-track" aria-hidden="true">
                        <span className="home-switch-thumb" />
                      </span>
                      <span className="home-switch-text">
                        {!isPrivate ? "ON · Public" : "OFF · Private"}
                      </span>
                    </button>
                  </div>

                  <div
                    className={`home-first-lock-row ${createWarning ? "needs-selection" : ""}`}
                    role="radiogroup"
                    aria-label={t("home.firstLockLabel")}
                    style={{ marginTop: "6px" }}
                  >
                    <span className="home-switch-label">{t("home.firstLockLabel")}</span>
                    <div className="home-first-lock-options">
                      {[
                        {
                          key: "team1",
                          label: team1Name.trim() || t("common.team1Default"),
                        },
                        {
                          key: "team2",
                          label: team2Name.trim() || t("common.team2Default"),
                        },
                      ].map((opt) => {
                        const selected = firstLockTeam === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={`home-first-lock-option is-${opt.key} ${
                              selected ? "is-selected" : ""
                            }`}
                            onClick={() => {
                              setFirstLockTeam(opt.key);
                              setCreateWarning("");
                            }}
                          >
                            <span className="home-first-lock-check" aria-hidden="true">
                              {selected ? "✓" : ""}
                            </span>
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {!discordUser?.id && (
                    <div
                      className="home-feedback error"
                      role="alert"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "10px",
                        flexWrap: "wrap",
                      }}
                    >
                      <span>{t("home.discordRequiredBanner")}</span>
                      <DiscordLoginButton compact />
                    </div>
                  )}

                  {createWarning && (
                    <div className="home-feedback warning" role="alert">
                      {createWarning}
                    </div>
                  )}

                  {createError && (
                    <div className="home-feedback error" role="alert">
                      {createError}
                    </div>
                  )}
                </div>

                <div className="home-btn-row">
                  <button
                    type="button"
                    className="home-primary-btn"
                    disabled={!discordUser?.id}
                    onMouseEnter={loadSideSpinModal}
                    onFocus={loadSideSpinModal}
                    onClick={createRoom}
                  >
                    {t("home.createRoomBtn")}
                  </button>
                  <Link to="/rooms" className="home-secondary-btn">
                    {t("home.viewActiveRoomsBtn")}
                  </Link>
                </div>
              </div>
            )}

            {links && (
              <div className="home-form-stack">
                <div className="home-feedback info" role="status">
                  {t("home.roomCreatedInfo")}<strong>#{links.roomID.slice(-6)}</strong>{t("home.forMatchup")}
                  <strong>{links.team1Name}</strong> vs <strong>{links.team2Name}</strong>
                  {links.isPrivate ? ` · ${t("home.privateTag")}` : ` · ${t("home.publicTag")}`}
                  {links.hasPassword ? t("home.withPassword") : ""}
                  {links.creatorName ? t("home.creatorLabel", { name: links.creatorName }) : ""}.
                </div>

                <div className="home-links-list">
                  {[
                    { key: "host", title: t("home.roleHost"), url: links.host },
                    { key: "team1", title: links.team1Name, url: links.team1 },
                    { key: "team2", title: links.team2Name, url: links.team2 },
                    { key: "stream", title: t("home.roleSpectator"), url: links.stream },
                  ].map((item) => (
                    <div key={item.key} className="home-link-item">
                      <div className="home-link-role">{item.title}</div>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="home-link-url"
                        title={item.url}
                      >
                        {item.url}
                      </a>
                      <button
                        type="button"
                        className="home-copy-btn"
                        onClick={() => copyText(item.url, item.key)}
                      >
                        {copiedRole === item.key ? t("home.copied") : t("home.copy")}
                      </button>
                    </div>
                  ))}
                </div>

                <div className="home-btn-row">
                  <button
                    type="button"
                    className="home-secondary-btn"
                    onClick={() => {
                      setLinks(null);
                      setTeam1Name("");
                      setTeam2Name("");
                      setUsePassword(false);
                      setRoomPassword("");
                      setShowPassword(false);
                      setFirstLockTeam("");
                      setCreateWarning("");
                    }}
                  >
                    {t("home.createAnotherRoom")}
                  </button>
                  <button
                    type="button"
                    className="home-secondary-btn"
                    onClick={copyAllLinksBundle}
                  >
                    {copiedRole === "all" ? t("home.copiedBundle") : t("home.copyAllLinks")}
                  </button>
                  <a
                    href={links.host}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="home-primary-btn"
                    style={{ textDecoration: "none" }}
                  >
                    {t("home.enterAsHost")}
                  </a>
                </div>
              </div>
            )}
            </div>
          </section>

          {/* RIGHT: PUBLIC COMMUNITY TOOLS */}
          <nav className="home-tools-col" aria-label={t("home.toolsNavAria")}>
            <h2 className="home-tools-heading">{t("home.toolsHeading")}</h2>
            <div className="home-tools-panel">

            <Link to="/rooms" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">{t("home.toolRoomsTitle")}</span>
                <span className="home-tool-desc">
                  {t("home.toolRoomsDesc")}
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/history" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">{t("home.toolHistoryTitle")}</span>
                <span className="home-tool-desc">
                  {t("home.toolHistoryDesc")}
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/calculator" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">{t("home.toolCalcTitle")}</span>
                <span className="home-tool-desc">
                  {t("home.toolCalcDesc")}
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/data" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">{t("home.toolDataTitle")}</span>
                <span className="home-tool-desc">
                  {t("home.toolDataDesc")}
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/stats" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">{t("home.toolStatsTitle")}</span>
                <span className="home-tool-desc">
                  {t("home.toolStatsDesc")}
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/bracket" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">{t("home.toolBracketTitle")}</span>
                <span className="home-tool-desc">
                  {t("home.toolBracketDesc")}
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>
            </div>
          </nav>
        </main>
      </div>

      {pendingRoomDraft && (
        <Suspense fallback={null}>
          <SideSpinModal
            initialTeam1Name={pendingRoomDraft.team1Name}
            initialTeam2Name={pendingRoomDraft.team2Name}
            isSubmitting={isCreatingRoom}
            onConfirmCreate={finalizeCreateRoom}
            onSkipCreate={() =>
              finalizeCreateRoom(
                pendingRoomDraft.team1Name,
                pendingRoomDraft.team2Name
              )
            }
            onClose={() => setPendingRoomDraft(null)}
          />
        </Suspense>
      )}

      <footer className="home-footer">
        <span>{t("home.footerLeft")}</span>
        <span>{t("home.footerRight")}</span>
      </footer>
    </div>
  );
}
