import "../styles/data.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import HsrFilterIcons from "../components/HsrFilterIcons";
import LanguageToggleButton from "../components/LanguageToggleButton";
import ThemeToggleButton from "../components/ThemeToggleButton";
import { useLanguage } from "../context/LanguageContext";
import {
  getElementIcon,
  getElementLabel,
  getPathIcon,
  getPathLabel,
  matchesElementAndPath,
} from "../utils/hsrMeta";
import { loadBalanceSheet } from "../utils/balanceSheet";
import { resolveAssetUrl } from "../utils/assets";

const CHAR_TIERS = ["E0", "E1", "E2", "E3", "E4", "E5", "E6"];
const LC_TIERS = ["S1", "S2", "S3", "S4", "S5"];

function formatCost(val) {
  const num = Number(val);
  return Number.isFinite(num) ? num.toFixed(1) : "0.0";
}

export default function DataPage() {
  const { lang, t } = useLanguage();
  const [characters, setCharacters] = useState([]);
  const [lightcones, setLightcones] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [usingFallback, setUsingFallback] = useState(false);

  const [viewTab, setViewTab] = useState("both"); // "both" | "chars" | "lcs"
  const [charSearch, setCharSearch] = useState("");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [elementFilter, setElementFilter] = useState("all");
  const [pathFilter, setPathFilter] = useState("all");
  const [lcSearch, setLcSearch] = useState("");

  const [charSort, setCharSort] = useState("name");
  const [lcSort, setLcSort] = useState("name");
  const [charAsc, setCharAsc] = useState(true);
  const [lcAsc, setLcAsc] = useState(true);

  useEffect(() => {
    document.title = t("data.docTitle");
  }, [t]);

  const loadData = useCallback((signal, forceRefresh = false) => {
    return loadBalanceSheet({
      signal,
      forceRefresh,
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

  const handleCharHeaderSort = (col) => {
    if (charSort === col) {
      setCharAsc((v) => !v);
    } else {
      setCharSort(col);
      setCharAsc(true);
    }
  };

  const handleLcHeaderSort = (col) => {
    if (lcSort === col) {
      setLcAsc((v) => !v);
    } else {
      setLcSort(col);
      setLcAsc(true);
    }
  };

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
        if (charSort === "name") {
          return charAsc
            ? (a.characterName || "").localeCompare(b.characterName || "")
            : (b.characterName || "").localeCompare(a.characterName || "");
        }
        const diff = Number(a[charSort] ?? 0) - Number(b[charSort] ?? 0);
        return charAsc ? diff : -diff;
      });
  }, [characters, charSearch, rarityFilter, elementFilter, pathFilter, charSort, charAsc]);

  const filteredLC = useMemo(() => {
    const q = lcSearch.trim().toLowerCase();
    return lightcones
      .filter((lc) => {
        if (!q) return true;
        return (
          (lc.lightConeName || "").toLowerCase().includes(q) ||
          (lc.characterName || "").toLowerCase().includes(q)
        );
      })
      .toSorted((a, b) => {
        if (lcSort === "name") {
          return lcAsc
            ? (a.lightConeName || "").localeCompare(b.lightConeName || "")
            : (b.lightConeName || "").localeCompare(a.lightConeName || "");
        }
        if (lcSort === "character") {
          return lcAsc
            ? (a.characterName || "").localeCompare(b.characterName || "")
            : (b.characterName || "").localeCompare(a.characterName || "");
        }
        const diff = Number(a[lcSort] ?? 0) - Number(b[lcSort] ?? 0);
        return lcAsc ? diff : -diff;
      });
  }, [lightcones, lcSearch, lcSort, lcAsc]);

  const showChars = viewTab === "both" || viewTab === "chars";
  const showLcs = viewTab === "both" || viewTab === "lcs";

  return (
    <div className="data-page">
      <header className="data-topbar">
        <div className="data-topbar-left">
          <Link to="/" className="data-nav-btn">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            {t("common.home")}
          </Link>
          <h1 className="data-title">{t("data.title")}</h1>
        </div>

        <div className="data-view-tabs" role="tablist" aria-label={t("data.viewModeAria")}>
          {[
            { id: "both", label: t("data.tabBoth") },
            { id: "chars", label: t("data.tabChars", { count: characters.length }) },
            { id: "lcs", label: t("data.tabLcs", { count: lightcones.length }) },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={viewTab === tab.id}
              className={`data-tab-btn ${viewTab === tab.id ? "active" : ""}`}
              onClick={() => setViewTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <nav className="data-nav-links" aria-label={t("home.toolsNavAria")}>
          <button
            type="button"
            className="data-nav-btn"
            disabled={isRefreshing}
            title={t("common.refreshPointsTitle")}
            onClick={() => loadData(undefined, true)}
          >
            {isRefreshing ? t("common.refreshingPoints") : t("common.refreshPoints")}
          </button>
          <LanguageToggleButton compact />
          <ThemeToggleButton compact />
          <Link to="/calculator" className="data-nav-btn">
            {t("common.calculator")}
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

      <main className={`data-grid-layout ${viewTab !== "both" ? "single-col" : ""}`}>
        {/* ================= CHARACTERS ================= */}
        {showChars && (
          <section className="data-panel" aria-labelledby="chars-heading">
            <div className="data-panel-header">
              <h2 id="chars-heading">{t("data.charsHeading")}</h2>
              <span className="data-count-tag">
                {t("data.showingCount", { shown: filteredCharacters.length, total: characters.length })}
              </span>
            </div>

            <div className="control-bar">
              <input
                aria-label={t("data.searchCharAria")}
                placeholder={t("data.searchCharPlaceholder")}
                value={charSearch}
                onChange={(e) => setCharSearch(e.target.value)}
              />

              {[
                { id: "all", label: t("common.all") },
                { id: "5", label: "5★" },
                { id: "4", label: "4★" },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={rarityFilter === r.id ? "active-chip" : ""}
                  onClick={() => setRarityFilter(r.id)}
                >
                  {r.label}
                </button>
              ))}

              <HsrFilterIcons
                elementFilter={elementFilter}
                onElementChange={setElementFilter}
                pathFilter={pathFilter}
                onPathChange={setPathFilter}
              />

              <select
                aria-label={t("data.sortCharColAria")}
                value={charSort}
                onChange={(e) => setCharSort(e.target.value)}
              >
                <option value="name">{t("data.sortByName")}</option>
                {CHAR_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {t("data.sortByTier", { tier })}
                  </option>
                ))}
              </select>

              <button type="button" onClick={() => setCharAsc((v) => !v)}>
                {charAsc ? t("data.sortAsc") : t("data.sortDesc")}
              </button>
            </div>

            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>
                      <button
                        type="button"
                        className={`th-sort-btn ${charSort === "name" ? "is-sorted" : ""}`}
                        onClick={() => handleCharHeaderSort("name")}
                      >
                        {t("data.colCharacter")} {charSort === "name" ? (charAsc ? "↑" : "↓") : ""}
                      </button>
                    </th>
                    {CHAR_TIERS.map((tier) => (
                      <th key={tier} className="num-col">
                        <button
                          type="button"
                          className={`th-sort-btn ${charSort === tier ? "is-sorted" : ""}`}
                          onClick={() => handleCharHeaderSort(tier)}
                        >
                          {tier} {charSort === tier ? (charAsc ? "↑" : "↓") : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {isLoading ? (
                    <tr>
                      <td colSpan={8} className="data-empty-row">
                        {t("data.loadingChars")}
                      </td>
                    </tr>
                  ) : filteredCharacters.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="data-empty-row">
                        {t("data.emptyChars")}
                      </td>
                    </tr>
                  ) : (
                    filteredCharacters.map((c, idx) => {
                      const rarity = Number(c.rarity) === 5 ? 5 : 4;
                      const elLabel = getElementLabel(c, lang);
                      const pathLabel = getPathLabel(c, lang);
                      const elIcon = getElementIcon(c);
                      const pathIcon = getPathIcon(c);
                      return (
                        <tr key={c.characterName}>
                          <td>
                            <div className="entity-cell">
                              <img
                                src={resolveAssetUrl(c.imageIcon)}
                                alt={c.characterName}
                                className={`icon-img rarity-${rarity}`}
                                loading={idx < 24 ? "eager" : "lazy"}
                              />
                              <div className="entity-name-wrap">
                                <span className="entity-primary-name">{c.characterName}</span>
                                <span className="entity-sub-name hsr-meta-inline">
                                  <span>{rarity}★</span>
                                  {elLabel && (
                                    <span className="hsr-meta-badge">
                                      {elIcon && <img src={elIcon} alt="" className="hsr-meta-icon" />}
                                      {elLabel}
                                    </span>
                                  )}
                                  {pathLabel && (
                                    <span className="hsr-meta-badge">
                                      {pathIcon && <img src={pathIcon} alt="" className="hsr-meta-icon" />}
                                      {pathLabel}
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                          </td>
                          {CHAR_TIERS.map((tier) => (
                            <td
                              key={tier}
                              className={`num-cell ${charSort === tier ? "sorted-col" : ""}`}
                            >
                              {formatCost(c[tier])}
                            </td>
                          ))}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="mobile-list">
              {filteredCharacters.map((c) => (
                <article className="mobile-card" key={`m-${c.characterName}`}>
                  <div className="mobile-card-head">
                    <img
                      src={resolveAssetUrl(c.imageIcon)}
                      alt={c.characterName}
                      loading="lazy"
                    />
                    <div>
                      <div className="mobile-title">{c.characterName}</div>
                      <div className="entity-sub-name hsr-meta-inline">
                        <span>{Number(c.rarity) === 5 ? "5★" : "4★"}</span>
                        {getElementLabel(c, lang) && (
                          <span className="hsr-meta-badge">
                            {getElementIcon(c) && (
                              <img src={getElementIcon(c)} alt="" className="hsr-meta-icon" />
                            )}
                            {getElementLabel(c, lang)}
                          </span>
                        )}
                        {getPathLabel(c, lang) && (
                          <span className="hsr-meta-badge">
                            {getPathIcon(c) && (
                              <img src={getPathIcon(c)} alt="" className="hsr-meta-icon" />
                            )}
                            {getPathLabel(c, lang)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="mobile-stats">
                    {CHAR_TIERS.map((tier) => (
                      <div key={tier}>
                        {tier}: {formatCost(c[tier])}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* ================= LIGHT CONES ================= */}
        {showLcs && (
          <section className="data-panel" aria-labelledby="lcs-heading">
            <div className="data-panel-header">
              <h2 id="lcs-heading">{t("data.lcsHeading")}</h2>
              <span className="data-count-tag">
                {t("data.showingCount", { shown: filteredLC.length, total: lightcones.length })}
              </span>
            </div>

            <div className="control-bar">
              <input
                aria-label={t("data.searchLcAria")}
                placeholder={t("data.searchLcPlaceholder")}
                value={lcSearch}
                onChange={(e) => setLcSearch(e.target.value)}
              />

              <select
                aria-label={t("data.sortLcColAria")}
                value={lcSort}
                onChange={(e) => setLcSort(e.target.value)}
              >
                <option value="name">{t("data.sortByLcName")}</option>
                <option value="character">{t("data.sortByOwner")}</option>
                {LC_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {t("data.sortByTier", { tier })}
                  </option>
                ))}
              </select>

              <button type="button" onClick={() => setLcAsc((v) => !v)}>
                {lcAsc ? t("data.sortAsc") : t("data.sortDesc")}
              </button>
            </div>

            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>
                      <button
                        type="button"
                        className={`th-sort-btn ${lcSort === "name" ? "is-sorted" : ""}`}
                        onClick={() => handleLcHeaderSort("name")}
                      >
                        {t("data.colLightCone")} {lcSort === "name" ? (lcAsc ? "↑" : "↓") : ""}
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        className={`th-sort-btn ${lcSort === "character" ? "is-sorted" : ""}`}
                        onClick={() => handleLcHeaderSort("character")}
                      >
                        {t("data.colCharacter")} {lcSort === "character" ? (lcAsc ? "↑" : "↓") : ""}
                      </button>
                    </th>
                    {LC_TIERS.map((tier) => (
                      <th key={tier} className="num-col">
                        <button
                          type="button"
                          className={`th-sort-btn ${lcSort === tier ? "is-sorted" : ""}`}
                          onClick={() => handleLcHeaderSort(tier)}
                        >
                          {tier} {lcSort === tier ? (lcAsc ? "↑" : "↓") : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {isLoading ? (
                    <tr>
                      <td colSpan={7} className="data-empty-row">
                        {t("data.loadingLcs")}
                      </td>
                    </tr>
                  ) : filteredLC.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="data-empty-row">
                        {t("data.emptyLcs")}
                      </td>
                    </tr>
                  ) : (
                    filteredLC.map((lc, idx) => (
                      <tr key={`${lc.lightConeName}-${lc.characterName}`}>
                        <td>
                          <div className="entity-cell">
                            <img
                              src={resolveAssetUrl(lc.imageUrl)}
                              alt={lc.lightConeName || lc.characterName}
                              className="icon-img"
                              loading={idx < 24 ? "eager" : "lazy"}
                            />
                            <span className="entity-primary-name">
                              {lc.lightConeName || lc.characterName}
                            </span>
                          </div>
                        </td>
                        <td style={{ color: "#cbd5e1" }}>{lc.characterName}</td>
                        {LC_TIERS.map((tier) => (
                          <td
                            key={tier}
                            className={`num-cell ${lcSort === tier ? "sorted-col" : ""}`}
                          >
                            {formatCost(lc[tier])}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="mobile-list">
              {filteredLC.map((lc) => (
                <article
                  className="mobile-card"
                  key={`m-${lc.lightConeName}-${lc.characterName}`}
                >
                  <div className="mobile-card-head">
                    <img
                      src={resolveAssetUrl(lc.imageUrl)}
                      alt={lc.lightConeName || lc.characterName}
                      loading="lazy"
                    />
                    <div>
                      <div className="mobile-title">
                        {lc.lightConeName || lc.characterName}
                      </div>
                      <div className="entity-sub-name">{lc.characterName}</div>
                    </div>
                  </div>
                  <div className="mobile-stats">
                    {LC_TIERS.map((tier) => (
                      <div key={tier}>
                        {tier}: {formatCost(lc[tier])}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
