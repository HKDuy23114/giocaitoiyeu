import { useEffect, useMemo, useState } from "react";
import { onValue, ref } from "firebase/database";
import { Link } from "react-router-dom";
import { db } from "../firebase";
import { useDiscordAuth } from "../context/useDiscordAuth";
import { isDiscordRoomCreator } from "../utils/discordAuth";
import LanguageToggleButton from "../components/LanguageToggleButton";
import ThemeToggleButton from "../components/ThemeToggleButton";
import { useLanguage } from "../context/LanguageContext";
import "../styles/history.css";

const TEAM1_PICK_INDICES = [4, 7, 8, 11, 15, 16, 19, 20];
const TEAM2_PICK_INDICES = [5, 6, 9, 10, 14, 17, 18, 21];

function resolveAssetUrl(src) {
  if (!src || typeof src !== "string") return "";
  const trimmed = src.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/")
  ) {
    return trimmed;
  }
  return `/${trimmed}`;
}

function formatDateTime(ts, lang = "vi") {
  if (!ts) return "—";
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(lang === "en" ? "en-US" : "vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function computeStatsFromDraft(draft, pickIndices) {
  let totalCost = 0;
  let pickedCount = 0;
  pickIndices.forEach((idx) => {
    const c = draft?.[idx];
    if (!c) return;
    pickedCount += 1;
    const eidolonKey = "point" + (c.eidolon || "E0");
    totalCost += Number(c[eidolonKey] ?? 0);
    if (c.lightCone && c.superimposition) {
      totalCost += Number(c.lightCone[c.superimposition] ?? 0);
    }
  });
  const basePoint = pickedCount > 0 ? (totalCost - 30) / 5 : 0;
  return { totalCost, basePoint };
}

function normalizeMatchRecord(roomID, raw, defaultTeam1 = "Đội 1", defaultTeam2 = "Đội 2") {
  const draft = Array.isArray(raw.draft) ? raw.draft : [];
  const mr = raw.matchResult || {};
  const t1Res = {
    firstHalf: Number(mr.team1?.firstHalf ?? 0),
    secondHalf: Number(mr.team1?.secondHalf ?? 0),
    deaths: Number(mr.team1?.deaths ?? 0),
    penalty: Number(mr.team1?.penalty ?? 0),
  };
  const t2Res = {
    firstHalf: Number(mr.team2?.firstHalf ?? 0),
    secondHalf: Number(mr.team2?.secondHalf ?? 0),
    deaths: Number(mr.team2?.deaths ?? 0),
    penalty: Number(mr.team2?.penalty ?? 0),
  };

  const t1Computed = computeStatsFromDraft(draft, TEAM1_PICK_INDICES);
  const t2Computed = computeStatsFromDraft(draft, TEAM2_PICK_INDICES);

  const t1Base = raw.team1Stats?.basePoint ?? t1Computed.basePoint;
  const t2Base = raw.team2Stats?.basePoint ?? t2Computed.basePoint;

  const t1TotalCost = raw.team1Stats?.totalCost ?? t1Computed.totalCost;
  const t2TotalCost = raw.team2Stats?.totalCost ?? t2Computed.totalCost;

  const t1TotalPoint =
    raw.team1Stats?.totalPoint ??
    t1Base + t1Res.firstHalf + t1Res.secondHalf + t1Res.deaths + t1Res.penalty;
  const t2TotalPoint =
    raw.team2Stats?.totalPoint ??
    t2Base + t2Res.firstHalf + t2Res.secondHalf + t2Res.deaths + t2Res.penalty;

  const team1Name = raw.team1Name || defaultTeam1;
  const team2Name = raw.team2Name || defaultTeam2;

  const winner =
    raw.winner ||
    (t1TotalPoint < t2TotalPoint
      ? team1Name
      : t2TotalPoint < t1TotalPoint
      ? team2Name
      : "DRAW");

  return {
    roomID,
    team1Name,
    team2Name,
    createdAt: Number(raw.createdAt || 0),
    finalizedAt: Number(raw.finalizedAt || raw.createdAt || 0),
    bossPick: Array.isArray(raw.bossPick) ? raw.bossPick : [],
    banMode: raw.banMode || "global",
    bans: Array.isArray(raw.bans) ? raw.bans : [],
    teamBans: raw.teamBans || { team1: [], team2: [] },
    draft,
    lineup: raw.lineup || { team1: { node1: [], node2: [] }, team2: { node1: [], node2: [] } },
    t1Res,
    t2Res,
    t1Stats: { totalCost: Number(t1TotalCost), basePoint: Number(t1Base), totalPoint: Number(t1TotalPoint) },
    t2Stats: { totalCost: Number(t2TotalCost), basePoint: Number(t2Base), totalPoint: Number(t2TotalPoint) },
    winner,
  };
}

export default function HistoryPage() {
  const { user: discordUser } = useDiscordAuth();
  const { lang, t } = useLanguage();
  const [archivedMatches, setArchivedMatches] = useState({});
  const [activeFinalizedRooms, setActiveFinalizedRooms] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  useEffect(() => {
    document.title = t("history.docTitle");
  }, [t]);

  useEffect(() => {
    let loadedHistory = false;
    let loadedRooms = false;
    const markDone = () => {
      if (loadedHistory && loadedRooms) setIsLoading(false);
    };

    const unsubHistory = onValue(
      ref(db, "matchHistory"),
      (snap) => {
        setArchivedMatches(snap.val() || {});
        loadedHistory = true;
        markDone();
      },
      () => {
        loadedHistory = true;
        markDone();
      }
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
        loadedRooms = true;
        markDone();
      },
      () => {
        loadedRooms = true;
        markDone();
      }
    );

    return () => {
      unsubHistory();
      unsubRooms();
    };
  }, []);

  const matches = useMemo(() => {
    const mergedMap = new Map();
    Object.entries(activeFinalizedRooms).forEach(([id, data]) => {
      const isOfficial = Boolean(data?.isOfficial || data?.matchResult?.isOfficial);
      if (!isOfficial) return;
      mergedMap.set(id, normalizeMatchRecord(id, data, t("common.team1Default"), t("common.team2Default")));
    });
    Object.entries(archivedMatches).forEach(([id, data]) => {
      if (!data) return;
      if (data.isOfficial === false) return;
      mergedMap.set(id, normalizeMatchRecord(id, data, t("common.team1Default"), t("common.team2Default")));
    });
    const list = Array.from(mergedMap.values());
    list.sort((a, b) => b.finalizedAt - a.finalizedAt);
    return list;
  }, [archivedMatches, activeFinalizedRooms, t]);

  const filteredMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return matches;
    return matches.filter((m) => {
      if (m.team1Name.toLowerCase().includes(q)) return true;
      if (m.team2Name.toLowerCase().includes(q)) return true;
      if (m.roomID.toLowerCase().includes(q)) return true;
      if (m.bossPick.some((b) => (b?.name || "").toLowerCase().includes(q))) return true;
      if (m.draft.some((c) => (c?.characterName || "").toLowerCase().includes(q))) return true;
      return false;
    });
  }, [matches, search]);

  const toggleExpand = (roomID) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(roomID)) next.delete(roomID);
      else next.add(roomID);
      return next;
    });
  };

  const renderPickTile = (char, key) => {
    if (!char) return null;
    const rarity = Number(char.rarity) === 5 ? 5 : 4;
    const lcImage = char.lightConeImage || char.lightCone?.imageUrl;
    const lcName = char.lightCone?.lightConeName || "Light Cone";
    const hasLightCone = Boolean(lcImage || char.lightCone?.lightConeName);

    return (
      <div key={key} className={`history-pick-tile rarity-${rarity}`}>
        <div className="history-pick-top">
          <img
            className="history-pick-avatar"
            src={resolveAssetUrl(char.imageFull)}
            alt={char.characterName}
          />
          <div className="history-pick-name" title={char.characterName}>
            {char.characterName}
          </div>
        </div>
        <div className="history-pick-badges">
          <span className="history-tier-tag">{char.eidolon || "E0"}</span>
          {hasLightCone && (
            <span
              className="history-lc-tag"
              title={`${lcName} (${char.superimposition || "S1"})`}
            >
              {lcImage && (
                <img
                  className="history-lc-thumb"
                  src={resolveAssetUrl(lcImage)}
                  alt={lcName}
                />
              )}
              <span>{char.superimposition || "S1"}</span>
            </span>
          )}
        </div>
      </div>
    );
  };

  const renderTeamPicks = (match, teamKey, pickIndices) => {
    const teamLineup = match.lineup?.[teamKey];
    const node1 = Array.isArray(teamLineup?.node1) ? teamLineup.node1 : [];
    const node2 = Array.isArray(teamLineup?.node2) ? teamLineup.node2 : [];
    const hasArrangedNodes = node1.length > 0 || node2.length > 0;

    if (hasArrangedNodes) {
      const assignedSet = new Set([...node1, ...node2]);
      const unassigned = pickIndices.filter((idx) => !assignedSet.has(idx));
      return (
        <>
          {node1.length > 0 && (
            <div className="history-picks-group">
              <span className="history-node-label">{t("history.node1Label")}</span>
              <div className="history-picks-grid">
                {node1.map((idx) => renderPickTile(match.draft[idx], `${teamKey}-n1-${idx}`))}
              </div>
            </div>
          )}
          {node2.length > 0 && (
            <div className="history-picks-group">
              <span className="history-node-label">{t("history.node2Label")}</span>
              <div className="history-picks-grid">
                {node2.map((idx) => renderPickTile(match.draft[idx], `${teamKey}-n2-${idx}`))}
              </div>
            </div>
          )}
          {unassigned.length > 0 && (
            <div className="history-picks-group">
              <span className="history-node-label">{t("history.unassignedLabel")}</span>
              <div className="history-picks-grid">
                {unassigned.map((idx) => renderPickTile(match.draft[idx], `${teamKey}-u-${idx}`))}
              </div>
            </div>
          )}
        </>
      );
    }

    return (
      <div className="history-picks-grid">
        {pickIndices.map((idx) => renderPickTile(match.draft[idx], `${teamKey}-p-${idx}`))}
      </div>
    );
  };

  return (
    <div className="history-page">
      <header className="history-topbar">
        <div className="history-topbar-left">
          <h1 className="history-title">{t("history.title")}</h1>
          <span className="history-count-pill">{t("history.countPill", { count: matches.length })}</span>
        </div>

        <nav className="history-nav-links" aria-label={t("home.toolsNavAria")}>
          <LanguageToggleButton compact />
          <ThemeToggleButton compact />
          <Link to="/" className="history-nav-btn">
            {t("common.home")}
          </Link>
          <Link to="/rooms" className="history-nav-btn">
            {t("common.rooms")}
          </Link>
          <Link to="/calculator" className="history-nav-btn">
            {t("common.calculator")}
          </Link>
          <Link to="/data" className="history-nav-btn">
            {t("common.balanceSheet")}
          </Link>
        </nav>
      </header>

      <div className="history-toolbar">
        <input
          type="search"
          className="history-search-input"
          placeholder={t("history.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label={t("history.searchAria")}
        />
        <span className="history-rule-note">
          {t("history.ruleNote")}
        </span>
      </div>

      {isLoading ? (
        <div className="history-empty">
          <p>{t("history.loading")}</p>
        </div>
      ) : filteredMatches.length === 0 ? (
        <div className="history-empty">
          <h2>
            {matches.length === 0
              ? t("history.emptyTitleNone")
              : t("history.emptyTitleFilter")}
          </h2>
          <p>
            {matches.length === 0
              ? t("history.emptyDescNone")
              : t("history.emptyDescFilter")}
          </p>
        </div>
      ) : (
        <main className="history-list">
          {filteredMatches.map((m) => {
            const isExpanded = expandedIds.has(m.roomID);
            const t1Wins = m.winner === m.team1Name;
            const t2Wins = m.winner === m.team2Name;
            const isDraw = m.winner === "DRAW";
            const banSlots = [0, 1, 2, 3, 12, 13]
              .map((idx) => m.draft[idx])
              .filter(Boolean);

            return (
              <article key={m.roomID} className="history-match-panel">
                <div className="history-match-header">
                  <div className="history-match-meta">
                    <span className="history-id-code">#{m.roomID.slice(-6)}</span>
                    <span>{formatDateTime(m.finalizedAt, lang)}</span>
                  </div>

                  {m.bossPick.length > 0 && (
                    <div className="history-boss-chips">
                      {m.bossPick.map((b, i) => (
                        <span key={`${m.roomID}-b-${i}`} className="history-boss-chip">
                          Boss: {b?.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="history-scoreboard">
                  <div className={`history-team-summary team1 ${t1Wins ? "is-winner" : ""}`}>
                    <div className="history-team-info">
                      <div className="history-team-name-row">
                        <span className="history-team-name">{m.team1Name}</span>
                        {t1Wins && <span className="history-winner-badge">{t("history.winBadge")}</span>}
                        {isDraw && <span className="history-draw-badge">{t("history.drawBadge")}</span>}
                      </div>
                      <span className="history-team-substats">
                        Cost: {m.t1Stats.totalCost.toFixed(1)} · Cycle:{" "}
                        {m.t1Res.firstHalf + m.t1Res.secondHalf}
                      </span>
                    </div>
                    <div className="history-team-score">
                      <span className="history-score-value">
                        {m.t1Stats.totalPoint.toFixed(2)}
                      </span>
                      <span className="history-score-label">{t("history.totalPointLabel")}</span>
                    </div>
                  </div>

                  <div className="history-vs-center">
                    <span className="history-vs-text">VS</span>
                    <div className="history-actions-stack">
                      <button
                        type="button"
                        className="history-toggle-btn"
                        onClick={() => toggleExpand(m.roomID)}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? t("history.collapse") : t("history.viewDetails")}
                      </button>
                      <Link
                        to={`/draft?room=${encodeURIComponent(
                          m.roomID
                        )}&team1=${encodeURIComponent(
                          m.team1Name
                        )}&team2=${encodeURIComponent(m.team2Name)}&view=lineup`}
                        className="history-spectator-btn"
                      >
                        {t("history.viewAsSpectator")}
                      </Link>
                    </div>
                  </div>

                  <div className={`history-team-summary team2 ${t2Wins ? "is-winner" : ""}`}>
                    <div className="history-team-info">
                      <div className="history-team-name-row">
                        <span className="history-team-name">{m.team2Name}</span>
                        {t2Wins && <span className="history-winner-badge">{t("history.winBadge")}</span>}
                        {isDraw && <span className="history-draw-badge">{t("history.drawBadge")}</span>}
                      </div>
                      <span className="history-team-substats">
                        Cost: {m.t2Stats.totalCost.toFixed(1)} · Cycle:{" "}
                        {m.t2Res.firstHalf + m.t2Res.secondHalf}
                      </span>
                    </div>
                    <div className="history-team-score">
                      <span className="history-score-value">
                        {m.t2Stats.totalPoint.toFixed(2)}
                      </span>
                      <span className="history-score-label">{t("history.totalPointLabel")}</span>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="history-detail-body">
                    {(banSlots.length > 0 || m.bans.length > 0) && (
                      <div className="history-bans-bar">
                        <span className="history-bans-label">{t("history.bannedCharsLabel")}</span>
                        {m.bans.map((c, idx) => (
                          <span key={`gb-${idx}`} className="history-ban-pill">
                            {c.imageFull && (
                              <img src={resolveAssetUrl(c.imageFull)} alt={c.characterName} />
                            )}
                            {c.characterName} {t("history.globalBanTag")}
                          </span>
                        ))}
                        {banSlots.map((c, idx) => (
                          <span key={`sb-${idx}`} className="history-ban-pill">
                            {c.imageFull && (
                              <img src={resolveAssetUrl(c.imageFull)} alt={c.characterName} />
                            )}
                            {c.characterName}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="history-teams-detail-grid">
                      <div className="history-team-detail-col">
                        <h3 className="history-detail-col-title">
                          {t("history.detailColTitle", { team: m.team1Name })}
                        </h3>
                        <div className="history-breakdown-grid">
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.basePoint")}</span>
                            <span className="history-breakdown-val">
                              {m.t1Stats.basePoint >= 0 ? "+" : ""}
                              {m.t1Stats.basePoint.toFixed(2)}
                            </span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.cycleHalf1")}</span>
                            <span className="history-breakdown-val">{m.t1Res.firstHalf}</span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.cycleHalf2")}</span>
                            <span className="history-breakdown-val">{m.t1Res.secondHalf}</span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.deaths")}</span>
                            <span className="history-breakdown-val">{m.t1Res.deaths}</span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.penalty")}</span>
                            <span className="history-breakdown-val">{m.t1Res.penalty}</span>
                          </div>
                        </div>
                        {renderTeamPicks(m, "team1", TEAM1_PICK_INDICES)}
                      </div>

                      <div className="history-team-detail-col">
                        <h3 className="history-detail-col-title">
                          {t("history.detailColTitle", { team: m.team2Name })}
                        </h3>
                        <div className="history-breakdown-grid">
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.basePoint")}</span>
                            <span className="history-breakdown-val">
                              {m.t2Stats.basePoint >= 0 ? "+" : ""}
                              {m.t2Stats.basePoint.toFixed(2)}
                            </span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.cycleHalf1")}</span>
                            <span className="history-breakdown-val">{m.t2Res.firstHalf}</span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.cycleHalf2")}</span>
                            <span className="history-breakdown-val">{m.t2Res.secondHalf}</span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.deaths")}</span>
                            <span className="history-breakdown-val">{m.t2Res.deaths}</span>
                          </div>
                          <div className="history-breakdown-cell">
                            <span className="history-breakdown-label">{t("history.penalty")}</span>
                            <span className="history-breakdown-val">{m.t2Res.penalty}</span>
                          </div>
                        </div>
                        {renderTeamPicks(m, "team2", TEAM2_PICK_INDICES)}
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </main>
      )}
    </div>
  );
}
