import { useEffect, useMemo, useState } from "react";
import { onValue, ref } from "firebase/database";
import { Link } from "react-router-dom";
import { db } from "../firebase";
import { useLanguage } from "../context/LanguageContext";
import STATIC_CHARACTERS from "../data/charactersCatalog.json";
import { resolveAssetUrl } from "../utils/assets";
import { loadBalanceSheet } from "../utils/balanceSheet";
import { resolveMatchDraftIndices } from "../utils/draftFormat";
import "../styles/stats.css";

const STATIC_CHAR_MAP = new Map();
for (const c of STATIC_CHARACTERS) {
  if (c?.characterName) {
    STATIC_CHAR_MAP.set(c.characterName.trim().toLowerCase(), c);
  }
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

function normalizeMatchRecord(roomID, raw, defaultTeam1 = "Team 1", defaultTeam2 = "Team 2") {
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

  const { team1PickIndices, team2PickIndices, banIndices } = resolveMatchDraftIndices(raw, {
    defaultLegacy: true,
  });
  const t1Computed = computeStatsFromDraft(draft, team1PickIndices);
  const t2Computed = computeStatsFromDraft(draft, team2PickIndices);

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

  const team1Name = String(raw.team1Name || defaultTeam1).trim();
  const team2Name = String(raw.team2Name || defaultTeam2).trim();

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
    bossPick: Array.isArray(raw.bossPick) ? raw.bossPick : [],
    banMode: raw.banMode || "global",
    bans: Array.isArray(raw.bans) ? raw.bans : [],
    teamBans: raw.teamBans || { team1: [], team2: [] },
    draft,
    team1PickIndices,
    team2PickIndices,
    banIndices,
    t1Res,
    t2Res,
    t1Stats: { totalCost: Number(t1TotalCost), totalPoint: Number(t1TotalPoint) },
    t2Stats: { totalCost: Number(t2TotalCost), totalPoint: Number(t2TotalPoint) },
    winner,
  };
}

function getTopMapKey(freqMap) {
  let bestKey = "";
  let bestCount = 0;
  freqMap.forEach((count, key) => {
    if (count > bestCount) {
      bestCount = count;
      bestKey = key;
    }
  });
  return bestKey;
}

function formatPct(num) {
  if (!Number.isFinite(num)) return "0%";
  return `${Math.round(num * 10) / 10}%`;
}

function getWinBarClass(winRate) {
  if (winRate >= 55) return "is-win-high";
  if (winRate >= 45) return "is-win-mid";
  return "is-win-low";
}

export default function StatsPage() {
  const { t } = useLanguage();
  const [archivedMatches, setArchivedMatches] = useState({});
  const [activeFinalizedRooms, setActiveFinalizedRooms] = useState({});
  const [sheetCharacters, setSheetCharacters] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("chars"); // "chars" | "teams" | "lc" | "meta"
  const [search, setSearch] = useState("");
  const [charSort, setCharSort] = useState({ key: "winRate", dir: "desc" });
  const [teamSort, setTeamSort] = useState({ key: "winRate", dir: "desc" });
  const [lcSort, setLcSort] = useState({ key: "winRate", dir: "desc" });

  useEffect(() => {
    document.title = t("stats.docTitle");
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

  useEffect(() => {
    const controller = new AbortController();
    loadBalanceSheet({
      signal: controller.signal,
      onData: ({ characters }) => {
        if (Array.isArray(characters)) {
          setSheetCharacters(characters);
        }
      },
    });
    return () => controller.abort();
  }, []);

  const charCatalogMap = useMemo(() => {
    const map = new Map(STATIC_CHAR_MAP);
    for (const c of sheetCharacters) {
      if (c?.characterName) {
        map.set(c.characterName.trim().toLowerCase(), c);
      }
    }
    return map;
  }, [sheetCharacters]);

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
    return Array.from(mergedMap.values());
  }, [archivedMatches, activeFinalizedRooms, t]);

  const aggregated = useMemo(() => {
    const totalMatches = matches.length;
    let blueWins = 0;
    let redWins = 0;
    let cycleSumAllTeams = 0;

    const charMap = new Map();
    const teamMap = new Map();
    const lcMap = new Map();
    const bossMap = new Map();
    const bossPairMap = new Map();

    const ensureChar = (rawChar) => {
      const name = String(rawChar?.characterName || "").trim();
      if (!name) return null;
      const key = name.toLowerCase();
      const base = charCatalogMap.get(key);
      if (!charMap.has(key)) {
        charMap.set(key, {
          name: base?.characterName || name,
          rarity: Number(rawChar?.rarity ?? base?.rarity ?? 5) === 5 ? 5 : 4,
          imageIcon:
            rawChar?.imageIcon ||
            base?.imageIcon ||
            rawChar?.imageFull ||
            base?.imageFull ||
            "",
          element: rawChar?.element || base?.element || "",
          path: rawChar?.path || base?.path || "",
          pickCount: 0,
          banCount: 0,
          pickedMatches: new Set(),
          bannedMatches: new Set(),
          presenceMatches: new Set(),
          wins: 0,
          losses: 0,
        });
      } else {
        const existing = charMap.get(key);
        if (!existing.imageIcon) {
          existing.imageIcon =
            rawChar?.imageIcon ||
            base?.imageIcon ||
            rawChar?.imageFull ||
            base?.imageFull ||
            "";
        }
        if (!existing.element) existing.element = rawChar?.element || base?.element || "";
        if (!existing.path) existing.path = rawChar?.path || base?.path || "";
      }
      return charMap.get(key);
    };

    const ensureTeam = (teamName) => {
      const clean = String(teamName || "").trim();
      if (!clean) return null;
      const key = clean.toLowerCase();
      if (!teamMap.has(key)) {
        teamMap.set(key, {
          name: clean,
          matches: 0,
          wins: 0,
          losses: 0,
          totalPointSum: 0,
          cycleSum: 0,
          costSum: 0,
          deathsSum: 0,
          penaltySum: 0,
        });
      }
      return teamMap.get(key);
    };

    for (const m of matches) {
      const t1Won = m.winner === m.team1Name && m.winner !== "DRAW";
      const t2Won = m.winner === m.team2Name && m.winner !== "DRAW";

      if (t1Won) blueWins += 1;
      else if (t2Won) redWins += 1;

      const t1Cycles = m.t1Res.firstHalf + m.t1Res.secondHalf;
      const t2Cycles = m.t2Res.firstHalf + m.t2Res.secondHalf;
      cycleSumAllTeams += t1Cycles + t2Cycles;

      // Team stats
      const t1Entry = ensureTeam(m.team1Name);
      if (t1Entry) {
        t1Entry.matches += 1;
        if (t1Won) t1Entry.wins += 1;
        else if (t2Won) t1Entry.losses += 1;
        t1Entry.totalPointSum += m.t1Stats.totalPoint;
        t1Entry.cycleSum += t1Cycles;
        t1Entry.costSum += m.t1Stats.totalCost;
        t1Entry.deathsSum += m.t1Res.deaths;
        t1Entry.penaltySum += m.t1Res.penalty;
      }

      const t2Entry = ensureTeam(m.team2Name);
      if (t2Entry) {
        t2Entry.matches += 1;
        if (t2Won) t2Entry.wins += 1;
        else if (t1Won) t2Entry.losses += 1;
        t2Entry.totalPointSum += m.t2Stats.totalPoint;
        t2Entry.cycleSum += t2Cycles;
        t2Entry.costSum += m.t2Stats.totalCost;
        t2Entry.deathsSum += m.t2Res.deaths;
        t2Entry.penaltySum += m.t2Res.penalty;
      }

      // Bans (Draft bans + Global/Team pre-bans)
      const recordBan = (rawChar) => {
        const entry = ensureChar(rawChar);
        if (!entry) return;
        entry.banCount += 1;
        entry.bannedMatches.add(m.roomID);
        entry.presenceMatches.add(m.roomID);
      };

      m.banIndices.forEach((idx) => {
        if (m.draft[idx]) recordBan(m.draft[idx]);
      });

      if (m.banMode === "team") {
        (m.teamBans?.team1 || []).forEach(recordBan);
        (m.teamBans?.team2 || []).forEach(recordBan);
      } else {
        (m.bans || []).forEach(recordBan);
      }

      // Picks & Light Cones
      const processTeamPicks = (indices, won, lost) => {
        indices.forEach((idx) => {
          const c = m.draft[idx];
          if (!c) return;
          const entry = ensureChar(c);
          if (!entry) return;
          entry.pickCount += 1;
          entry.pickedMatches.add(m.roomID);
          entry.presenceMatches.add(m.roomID);
          if (won) entry.wins += 1;
          else if (lost) entry.losses += 1;

          // Light Cone
          const lcName = String(c.lightCone?.lightConeName || "").trim();
          if (lcName) {
            const lcKey = lcName.toLowerCase();
            if (!lcMap.has(lcKey)) {
              lcMap.set(lcKey, {
                name: lcName,
                imageUrl: c.lightConeImage || c.lightCone?.imageUrl || "",
                uses: 0,
                wins: 0,
                losses: 0,
                ranks: new Map(),
              });
            }
            const lcEntry = lcMap.get(lcKey);
            lcEntry.uses += 1;
            if (!lcEntry.imageUrl && (c.lightConeImage || c.lightCone?.imageUrl)) {
              lcEntry.imageUrl = c.lightConeImage || c.lightCone?.imageUrl;
            }
            if (won) lcEntry.wins += 1;
            else if (lost) lcEntry.losses += 1;
            const sup = c.superimposition || "S1";
            lcEntry.ranks.set(sup, (lcEntry.ranks.get(sup) || 0) + 1);
          }
        });
      };

      processTeamPicks(m.team1PickIndices, t1Won, t2Won);
      processTeamPicks(m.team2PickIndices, t2Won, t1Won);

      // Boss stats
      const avgMatchCycle = (t1Cycles + t2Cycles) / 2;
      const validBosses = (m.bossPick || [])
        .map((b) => ({
          name: String(b?.name || "").trim(),
          image: b?.image || b?.showImage || "",
        }))
        .filter((b) => b.name);

      validBosses.forEach((b) => {
        const bKey = b.name.toLowerCase();
        if (!bossMap.has(bKey)) {
          bossMap.set(bKey, {
            name: b.name,
            image: b.image,
            matches: 0,
            blueWins: 0,
            redWins: 0,
            draws: 0,
            cycleSum: 0,
          });
        }
        const bEntry = bossMap.get(bKey);
        bEntry.matches += 1;
        bEntry.cycleSum += avgMatchCycle;
        if (t1Won) bEntry.blueWins += 1;
        else if (t2Won) bEntry.redWins += 1;
        else bEntry.draws += 1;
      });

      if (validBosses.length >= 2) {
        const [first, second] = [validBosses[0], validBosses[1]].sort((a, b) =>
          a.name.toLowerCase().localeCompare(b.name.toLowerCase())
        );
        const pairKey = `${first.name.toLowerCase()}||${second.name.toLowerCase()}`;
        if (!bossPairMap.has(pairKey)) {
          bossPairMap.set(pairKey, {
            key: pairKey,
            boss1: first,
            boss2: second,
            matches: 0,
            blueWins: 0,
            redWins: 0,
            draws: 0,
            cycleSum: 0,
          });
        }
        const pEntry = bossPairMap.get(pairKey);
        pEntry.matches += 1;
        pEntry.cycleSum += avgMatchCycle;
        if (t1Won) pEntry.blueWins += 1;
        else if (t2Won) pEntry.redWins += 1;
        else pEntry.draws += 1;
      }
    }

    const characters = Array.from(charMap.values()).map((c) => {
      const decider = c.wins + c.losses;
      return {
        ...c,
        pickMatches: c.pickedMatches.size,
        banMatches: c.bannedMatches.size,
        presenceMatches: c.presenceMatches.size,
        pickRate: totalMatches > 0 ? (c.pickedMatches.size / totalMatches) * 100 : 0,
        banRate: totalMatches > 0 ? (c.bannedMatches.size / totalMatches) * 100 : 0,
        presenceRate: totalMatches > 0 ? (c.presenceMatches.size / totalMatches) * 100 : 0,
        winRate: decider > 0 ? (c.wins / decider) * 100 : 0,
      };
    });

    const teams = Array.from(teamMap.values()).map((tm) => ({
      ...tm,
      winRate: tm.matches > 0 ? (tm.wins / tm.matches) * 100 : 0,
      avgPoint: tm.matches > 0 ? tm.totalPointSum / tm.matches : 0,
      avgCycle: tm.matches > 0 ? tm.cycleSum / tm.matches : 0,
      avgCost: tm.matches > 0 ? tm.costSum / tm.matches : 0,
    }));

    const lightCones = Array.from(lcMap.values()).map((lc) => {
      const decider = lc.wins + lc.losses;
      return {
        ...lc,
        winRate: decider > 0 ? (lc.wins / decider) * 100 : 0,
        topRank: getTopMapKey(lc.ranks) || "—",
      };
    });

    const bosses = Array.from(bossMap.values())
      .map((b) => {
        const decider = b.blueWins + b.redWins;
        return {
          ...b,
          rate: totalMatches > 0 ? (b.matches / totalMatches) * 100 : 0,
          avgCycle: b.matches > 0 ? b.cycleSum / b.matches : 0,
          blueRate: decider > 0 ? (b.blueWins / decider) * 100 : 0,
          redRate: decider > 0 ? (b.redWins / decider) * 100 : 0,
        };
      })
      .sort((a, b) => b.matches - a.matches);

    const bossPairs = Array.from(bossPairMap.values())
      .map((p) => {
        const decider = p.blueWins + p.redWins;
        return {
          ...p,
          rate: totalMatches > 0 ? (p.matches / totalMatches) * 100 : 0,
          avgCycle: p.matches > 0 ? p.cycleSum / p.matches : 0,
          blueRate: decider > 0 ? (p.blueWins / decider) * 100 : 0,
          redRate: decider > 0 ? (p.redWins / decider) * 100 : 0,
        };
      })
      .sort((a, b) => b.matches - a.matches || a.avgCycle - b.avgCycle);

    return {
      totalMatches,
      blueWins,
      redWins,
      blueRate: blueWins + redWins > 0 ? (blueWins / (blueWins + redWins)) * 100 : 0,
      redRate: blueWins + redWins > 0 ? (redWins / (blueWins + redWins)) * 100 : 0,
      avgCyclePerTeam: totalMatches > 0 ? cycleSumAllTeams / (totalMatches * 2) : 0,
      pickedUniqueCount: characters.filter((c) => c.pickCount > 0).length,
      bannedUniqueCount: characters.filter((c) => c.banCount > 0).length,
      characters,
      teams,
      lightCones,
      bosses,
      bossPairs,
    };
  }, [matches, charCatalogMap]);

  const toggleSort = (setter, key) => {
    setter((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "desc" ? "asc" : "desc" }
        : { key, dir: key === "name" || key === "avgPoint" ? "asc" : "desc" }
    );
  };

  const sortedChars = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? aggregated.characters.filter((c) => c.name.toLowerCase().includes(q))
      : aggregated.characters;
    const { key, dir } = charSort;
    const sign = dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (key === "name") return sign * a.name.localeCompare(b.name);
      if (key === "pick") return sign * (a.pickRate - b.pickRate || a.pickCount - b.pickCount);
      if (key === "ban") return sign * (a.banRate - b.banRate || a.banCount - b.banCount);
      if (key === "winRate") return sign * (a.winRate - b.winRate || a.wins - b.wins);
      return sign * (a.presenceRate - b.presenceRate || a.pickCount - b.pickCount);
    });
  }, [aggregated.characters, search, charSort]);

  const sortedTeams = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? aggregated.teams.filter((tm) => tm.name.toLowerCase().includes(q))
      : aggregated.teams;
    const { key, dir } = teamSort;
    const sign = dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (key === "name") return sign * a.name.localeCompare(b.name);
      if (key === "matches") return sign * (a.matches - b.matches);
      if (key === "avgPoint") return sign * (a.avgPoint - b.avgPoint);
      if (key === "avgCycle") return sign * (a.avgCycle - b.avgCycle);
      return sign * (a.winRate - b.winRate || a.wins - b.wins);
    });
  }, [aggregated.teams, search, teamSort]);

  const sortedLcs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? aggregated.lightCones.filter((lc) => lc.name.toLowerCase().includes(q))
      : aggregated.lightCones;
    const { key, dir } = lcSort;
    const sign = dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (key === "name") return sign * a.name.localeCompare(b.name);
      if (key === "winRate") return sign * (a.winRate - b.winRate || a.wins - b.wins);
      return sign * (a.uses - b.uses || a.winRate - b.winRate);
    });
  }, [aggregated.lightCones, search, lcSort]);

  const filteredBosses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return aggregated.bosses;
    return aggregated.bosses.filter((b) => b.name.toLowerCase().includes(q));
  }, [aggregated.bosses, search]);

  const filteredBossPairs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return aggregated.bossPairs;
    return aggregated.bossPairs.filter(
      (p) =>
        p.boss1.name.toLowerCase().includes(q) ||
        p.boss2.name.toLowerCase().includes(q)
    );
  }, [aggregated.bossPairs, search]);

  const sortArrow = (sortState, key) => {
    if (sortState.key !== key) return "";
    return sortState.dir === "desc" ? " ↓" : " ↑";
  };

  return (
    <div className="stats-page">
      <header className="stats-topbar">
        <div className="stats-topbar-left">
          <h1 className="stats-title">{t("stats.title")}</h1>
          <span className="stats-count-pill">
            {t("stats.countPill", { count: aggregated.totalMatches })}
          </span>
        </div>

        <nav className="stats-nav-links" aria-label={t("home.toolsNavAria")}>
          <Link to="/data" className="stats-nav-btn">
            {t("common.balanceSheet")}
          </Link>
        </nav>
      </header>

      {isLoading ? (
        <div className="stats-empty">
          <p>{t("stats.loading")}</p>
        </div>
      ) : aggregated.totalMatches === 0 ? (
        <div className="stats-empty">
          <h2>{t("stats.emptyTitle")}</h2>
          <p>{t("stats.emptyDesc")}</p>
        </div>
      ) : (
        <main className="stats-shell">
          {/* KPI OVERVIEW */}
          <section className="stats-kpi-grid">
            <div className="stats-kpi-card">
              <span className="stats-kpi-label">{t("stats.kpiMatches")}</span>
              <span className="stats-kpi-value">{aggregated.totalMatches}</span>
              <span className="stats-kpi-sub">{t("stats.kpiMatchesSub")}</span>
            </div>

            <div className="stats-kpi-card">
              <span className="stats-kpi-label">{t("stats.kpiSideWin")}</span>
              <span className="stats-kpi-value">
                {formatPct(aggregated.blueRate)} / {formatPct(aggregated.redRate)}
              </span>
              <div className="stats-side-bar" aria-hidden="true">
                <div
                  className="stats-side-bar-blue"
                  style={{ width: `${aggregated.blueRate}%` }}
                />
                <div
                  className="stats-side-bar-red"
                  style={{ width: `${aggregated.redRate}%` }}
                />
              </div>
              <span className="stats-kpi-sub">
                {t("stats.kpiSideWinSub", {
                  blue: aggregated.blueWins,
                  red: aggregated.redWins,
                })}
              </span>
            </div>

            <div className="stats-kpi-card">
              <span className="stats-kpi-label">{t("stats.kpiAvgCycle")}</span>
              <span className="stats-kpi-value">
                {aggregated.avgCyclePerTeam.toFixed(2)}
              </span>
              <span className="stats-kpi-sub">{t("stats.kpiAvgCycleSub")}</span>
            </div>

            <div className="stats-kpi-card">
              <span className="stats-kpi-label">{t("stats.kpiPoolDiversity")}</span>
              <span className="stats-kpi-value">{aggregated.characters.length}</span>
              <span className="stats-kpi-sub">
                {t("stats.kpiPoolDiversitySub", {
                  picked: aggregated.pickedUniqueCount,
                  banned: aggregated.bannedUniqueCount,
                })}
              </span>
            </div>
          </section>

          {/* TABS & SEARCH */}
          <div className="stats-controls-bar">
            <div className="stats-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "chars"}
                className={`stats-tab-btn ${activeTab === "chars" ? "is-active" : ""}`}
                onClick={() => {
                  setActiveTab("chars");
                  setSearch("");
                }}
              >
                {t("stats.tabChars", { count: aggregated.characters.length })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "teams"}
                className={`stats-tab-btn ${activeTab === "teams" ? "is-active" : ""}`}
                onClick={() => {
                  setActiveTab("teams");
                  setSearch("");
                }}
              >
                {t("stats.tabTeams", { count: aggregated.teams.length })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "lc"}
                className={`stats-tab-btn ${activeTab === "lc" ? "is-active" : ""}`}
                onClick={() => {
                  setActiveTab("lc");
                  setSearch("");
                }}
              >
                {t("stats.tabLightCones", { count: aggregated.lightCones.length })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "meta"}
                className={`stats-tab-btn ${activeTab === "meta" ? "is-active" : ""}`}
                onClick={() => {
                  setActiveTab("meta");
                  setSearch("");
                }}
              >
                {t("stats.tabMeta")}
              </button>
            </div>

            <input
              type="search"
              className="stats-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === "chars"
                  ? t("stats.searchCharPlaceholder")
                  : activeTab === "teams"
                  ? t("stats.searchTeamPlaceholder")
                  : activeTab === "lc"
                  ? t("stats.searchLcPlaceholder")
                  : t("stats.searchMetaPlaceholder")
              }
            />
          </div>

          {/* TAB 1: CHARACTERS */}
          {activeTab === "chars" && (
            <div className="stats-table-wrap">
              <table className="stats-table">
                <thead>
                  <tr>
                    <th
                      className={`is-sortable ${charSort.key === "name" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setCharSort, "name")}
                    >
                      {t("stats.colChar")}
                      {sortArrow(charSort, "name")}
                    </th>
                    <th
                      className={`is-sortable ${charSort.key === "winRate" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setCharSort, "winRate")}
                    >
                      {t("stats.colWinRate")}
                      {sortArrow(charSort, "winRate")}
                    </th>
                    <th
                      className={`is-sortable ${charSort.key === "pick" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setCharSort, "pick")}
                    >
                      {t("stats.colPick")}
                      {sortArrow(charSort, "pick")}
                    </th>
                    <th
                      className={`is-sortable ${charSort.key === "ban" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setCharSort, "ban")}
                    >
                      {t("stats.colBan")}
                      {sortArrow(charSort, "ban")}
                    </th>
                    <th
                      className={`is-sortable ${charSort.key === "presence" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setCharSort, "presence")}
                    >
                      {t("stats.colPresence")}
                      {sortArrow(charSort, "presence")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedChars.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", padding: "24px" }}>
                        {t("stats.noRows")}
                      </td>
                    </tr>
                  ) : (
                    sortedChars.map((c) => (
                      <tr key={c.name}>
                        <td>
                          <div className="stats-entity-cell">
                            {c.imageIcon && (
                              <img
                                src={resolveAssetUrl(c.imageIcon)}
                                alt=""
                                className={`stats-avatar rarity-${c.rarity}`}
                              />
                            )}
                            <div>
                              <div className="stats-entity-name">{c.name}</div>
                              {(c.element || c.path) && (
                                <div className="stats-entity-sub">
                                  {[c.element, c.path].filter(Boolean).join(" · ")}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          {c.wins + c.losses > 0 ? (
                            <div className="stats-rate-cell">
                              <div className="stats-rate-top">
                                <span className="stats-rate-pct">{formatPct(c.winRate)}</span>
                                <span className="stats-rate-count">
                                  {c.wins}W-{c.losses}L
                                </span>
                              </div>
                              <div className="stats-mini-bar">
                                <div
                                  className={`stats-mini-fill ${getWinBarClass(c.winRate)}`}
                                  style={{ width: `${Math.min(100, c.winRate)}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="stats-rate-count">—</span>
                          )}
                        </td>
                        <td>
                          <div className="stats-rate-cell">
                            <div className="stats-rate-top">
                              <span className="stats-rate-pct">{formatPct(c.pickRate)}</span>
                              <span className="stats-rate-count">{c.pickCount}</span>
                            </div>
                            <div className="stats-mini-bar">
                              <div
                                className="stats-mini-fill is-pick"
                                style={{ width: `${Math.min(100, c.pickRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="stats-rate-cell">
                            <div className="stats-rate-top">
                              <span className="stats-rate-pct">{formatPct(c.banRate)}</span>
                              <span className="stats-rate-count">{c.banCount}</span>
                            </div>
                            <div className="stats-mini-bar">
                              <div
                                className="stats-mini-fill is-ban"
                                style={{ width: `${Math.min(100, c.banRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="stats-rate-cell">
                            <div className="stats-rate-top">
                              <span className="stats-rate-pct">
                                {formatPct(c.presenceRate)}
                              </span>
                              <span className="stats-rate-count">
                                {c.presenceMatches}/{aggregated.totalMatches}
                              </span>
                            </div>
                            <div className="stats-mini-bar">
                              <div
                                className="stats-mini-fill"
                                style={{ width: `${Math.min(100, c.presenceRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 2: TEAMS */}
          {activeTab === "teams" && (
            <div className="stats-table-wrap">
              <table className="stats-table">
                <thead>
                  <tr>
                    <th
                      className={`is-sortable ${teamSort.key === "name" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setTeamSort, "name")}
                    >
                      {t("stats.colTeam")}
                      {sortArrow(teamSort, "name")}
                    </th>
                    <th
                      className={`is-sortable ${teamSort.key === "winRate" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setTeamSort, "winRate")}
                    >
                      {t("stats.colWinRate")}
                      {sortArrow(teamSort, "winRate")}
                    </th>
                    <th
                      className={`is-sortable ${teamSort.key === "matches" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setTeamSort, "matches")}
                    >
                      {t("stats.colMatches")}
                      {sortArrow(teamSort, "matches")}
                    </th>
                    <th>{t("stats.colRecord")}</th>
                    <th
                      className={`is-sortable ${teamSort.key === "avgPoint" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setTeamSort, "avgPoint")}
                    >
                      {t("stats.colAvgPoint")}
                      {sortArrow(teamSort, "avgPoint")}
                    </th>
                    <th
                      className={`is-sortable ${teamSort.key === "avgCycle" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setTeamSort, "avgCycle")}
                    >
                      {t("stats.colAvgCycle")}
                      {sortArrow(teamSort, "avgCycle")}
                    </th>
                    <th>{t("stats.colAvgCost")}</th>
                    <th>{t("stats.colDeathsPenalty")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTeams.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: "center", padding: "24px" }}>
                        {t("stats.noRows")}
                      </td>
                    </tr>
                  ) : (
                    sortedTeams.map((tm) => (
                      <tr key={tm.name}>
                        <td>
                          <span className="stats-entity-name">{tm.name}</span>
                        </td>
                        <td>
                          <div className="stats-rate-cell">
                            <div className="stats-rate-top">
                              <span className="stats-rate-pct">{formatPct(tm.winRate)}</span>
                            </div>
                            <div className="stats-mini-bar">
                              <div
                                className={`stats-mini-fill ${getWinBarClass(tm.winRate)}`}
                                style={{ width: `${Math.min(100, tm.winRate)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td>{tm.matches}</td>
                        <td>
                          <span className="stats-badge">
                            {tm.wins} - {tm.losses}
                          </span>
                        </td>
                        <td>
                          <strong>{tm.avgPoint.toFixed(2)}</strong>
                        </td>
                        <td>{tm.avgCycle.toFixed(2)}</td>
                        <td>{tm.avgCost.toFixed(1)}</td>
                        <td>
                          {tm.deathsSum} / {tm.penaltySum}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 3: LIGHT CONES */}
          {activeTab === "lc" && (
            <div className="stats-table-wrap">
              <table className="stats-table">
                <thead>
                  <tr>
                    <th
                      className={`is-sortable ${lcSort.key === "name" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setLcSort, "name")}
                    >
                      {t("stats.colLc")}
                      {sortArrow(lcSort, "name")}
                    </th>
                    <th
                      className={`is-sortable ${lcSort.key === "winRate" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setLcSort, "winRate")}
                    >
                      {t("stats.colWinRate")}
                      {sortArrow(lcSort, "winRate")}
                    </th>
                    <th
                      className={`is-sortable ${lcSort.key === "uses" ? "is-sorted" : ""}`}
                      onClick={() => toggleSort(setLcSort, "uses")}
                    >
                      {t("stats.colLcUses")}
                      {sortArrow(lcSort, "uses")}
                    </th>
                    <th>{t("stats.colSuperimposition")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedLcs.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: "center", padding: "24px" }}>
                        {t("stats.noRows")}
                      </td>
                    </tr>
                  ) : (
                    sortedLcs.map((lc) => (
                      <tr key={lc.name}>
                        <td>
                          <div className="stats-entity-cell">
                            {lc.imageUrl && (
                              <img
                                src={resolveAssetUrl(lc.imageUrl)}
                                alt=""
                                className="stats-avatar"
                              />
                            )}
                            <span className="stats-entity-name">{lc.name}</span>
                          </div>
                        </td>
                        <td>
                          {lc.wins + lc.losses > 0 ? (
                            <div className="stats-rate-cell">
                              <div className="stats-rate-top">
                                <span className="stats-rate-pct">{formatPct(lc.winRate)}</span>
                                <span className="stats-rate-count">
                                  {lc.wins}W-{lc.losses}L
                                </span>
                              </div>
                              <div className="stats-mini-bar">
                                <div
                                  className={`stats-mini-fill ${getWinBarClass(lc.winRate)}`}
                                  style={{ width: `${Math.min(100, lc.winRate)}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="stats-rate-count">—</span>
                          )}
                        </td>
                        <td>
                          <strong>{lc.uses}</strong>
                        </td>
                        <td>
                          <span className="stats-badge is-gold">{lc.topRank}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 4: BOSSES & DUOS */}
          {activeTab === "meta" && (
            <div className="stats-meta-grid">
              <section className="stats-panel-card">
                <h2 className="stats-panel-title">{t("stats.bossPanelTitle")}</h2>
                {filteredBosses.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "13px" }}>
                    {t("stats.bossEmpty")}
                  </p>
                ) : (
                  <div className="stats-boss-list">
                    {filteredBosses.map((b) => (
                      <div key={b.name} className="stats-boss-row">
                        {b.image && (
                          <img
                            src={resolveAssetUrl(b.image)}
                            alt=""
                            className="stats-boss-img"
                          />
                        )}
                        <div className="stats-boss-info">
                          <div className="stats-entity-name">{b.name}</div>
                          <div className="stats-entity-sub">
                            {t("stats.bossAppearances", {
                              count: b.matches,
                              pct: Math.round(b.rate * 10) / 10,
                            })}{" "}
                            ·{" "}
                            {t("stats.bossAvgCycle", {
                              cycle: b.avgCycle.toFixed(2),
                            })}
                          </div>
                          <div className="stats-entity-sub">
                            {t("stats.bossSideSplit", {
                              blue: Math.round(b.blueRate),
                              red: Math.round(b.redRate),
                            })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="stats-panel-card">
                <h2 className="stats-panel-title">{t("stats.bossPairPanelTitle")}</h2>
                {filteredBossPairs.length === 0 ? (
                  <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: "13px" }}>
                    {t("stats.bossPairEmpty")}
                  </p>
                ) : (
                  <div className="stats-boss-list">
                    {filteredBossPairs.map((p) => (
                      <div key={p.key} className="stats-boss-row">
                        {(p.boss1.image || p.boss2.image) && (
                          <div className="stats-boss-pair-imgs">
                            {p.boss1.image && (
                              <img
                                src={resolveAssetUrl(p.boss1.image)}
                                alt=""
                                className="stats-boss-pair-img"
                              />
                            )}
                            {p.boss2.image && (
                              <img
                                src={resolveAssetUrl(p.boss2.image)}
                                alt=""
                                className="stats-boss-pair-img"
                              />
                            )}
                          </div>
                        )}
                        <div className="stats-boss-info">
                          <div className="stats-entity-name">
                            {p.boss1.name} + {p.boss2.name}
                          </div>
                          <div className="stats-entity-sub">
                            {t("stats.bossAppearances", {
                              count: p.matches,
                              pct: Math.round(p.rate * 10) / 10,
                            })}{" "}
                            ·{" "}
                            {t("stats.bossAvgCycle", {
                              cycle: p.avgCycle.toFixed(2),
                            })}
                          </div>
                          <div className="stats-entity-sub">
                            {t("stats.bossSideSplit", {
                              blue: Math.round(p.blueRate),
                              red: Math.round(p.redRate),
                            })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      )}
    </div>
  );
}
