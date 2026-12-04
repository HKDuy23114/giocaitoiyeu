import "../styles/data.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import HsrFilterIcons from "../components/HsrFilterIcons";
import ThemeToggleButton from "../components/ThemeToggleButton";
import {
  getElementIcon,
  getElementLabel,
  getPathIcon,
  getPathLabel,
  matchesElementAndPath,
} from "../utils/hsrMeta";
import { loadBalanceSheet } from "../utils/balanceSheet";

const CHAR_TIERS = ["E0", "E1", "E2", "E3", "E4", "E5", "E6"];
const LC_TIERS = ["S1", "S2", "S3", "S4", "S5"];

function resolveAssetUrl(src) {
  if (!src || typeof src !== "string") return "";
  const trimmed = src.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
    return trimmed;
  }
  return `/${trimmed}`;
}

function formatCost(val) {
  const num = Number(val);
  return Number.isFinite(num) ? num.toFixed(1) : "0.0";
}

export default function DataPage() {
  const [characters, setCharacters] = useState([]);
  const [lightcones, setLightcones] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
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
    document.title = "Bảng Điểm Cân Bằng — Giỏ Cải Tôi Yêu";
  }, []);

  const loadData = useCallback((signal) => {
    return loadBalanceSheet({
      signal,
      onLoadingChange: setIsLoading,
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
            Trang chủ
          </Link>
          <h1 className="data-title">Bảng Điểm Cân Bằng — Giỏ Cải Tôi Yêu</h1>
        </div>

        <div className="data-view-tabs" role="tablist" aria-label="Chế độ hiển thị bảng">
          {[
            { id: "both", label: "Xem song song" },
            { id: "chars", label: `Nhân vật (${characters.length})` },
            { id: "lcs", label: `Nón Ánh Sáng (${lightcones.length})` },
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

        <nav className="data-nav-links" aria-label="Chuyển nhanh công cụ">
          <ThemeToggleButton compact />
          <Link to="/calculator" className="data-nav-btn">
            Máy tính Cost
          </Link>
        </nav>
      </header>

      {usingFallback && (
        <div className="data-notice-bar" role="status">
          <span>
            Không kết nối được Google Sheets trực tuyến — đang hiển thị bản lưu dự phòng cục bộ.
          </span>
          <button type="button" onClick={loadData}>
            Thử tải lại
          </button>
        </div>
      )}

      <main className={`data-grid-layout ${viewTab !== "both" ? "single-col" : ""}`}>
        {/* ================= CHARACTERS ================= */}
        {showChars && (
          <section className="data-panel" aria-labelledby="chars-heading">
            <div className="data-panel-header">
              <h2 id="chars-heading">Điểm Nhân Vật (E0 – E6)</h2>
              <span className="data-count-tag">
                Hiển thị {filteredCharacters.length}/{characters.length}
              </span>
            </div>

            <div className="control-bar">
              <input
                aria-label="Tìm kiếm nhân vật"
                placeholder="Tìm tên nhân vật..."
                value={charSearch}
                onChange={(e) => setCharSearch(e.target.value)}
              />

              {[
                { id: "all", label: "Tất cả" },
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
                aria-label="Cột sắp xếp nhân vật"
                value={charSort}
                onChange={(e) => setCharSort(e.target.value)}
              >
                <option value="name">Xếp theo Tên</option>
                {CHAR_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    Xếp theo {tier}
                  </option>
                ))}
              </select>

              <button type="button" onClick={() => setCharAsc((v) => !v)}>
                {charAsc ? "Tăng dần ↑" : "Giảm dần ↓"}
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
                        Nhân vật {charSort === "name" ? (charAsc ? "↑" : "↓") : ""}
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
                        Đang tải bảng điểm nhân vật...
                      </td>
                    </tr>
                  ) : filteredCharacters.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="data-empty-row">
                        Không tìm thấy nhân vật khớp từ khóa.
                      </td>
                    </tr>
                  ) : (
                    filteredCharacters.map((c, idx) => {
                      const rarity = Number(c.rarity) === 5 ? 5 : 4;
                      const elLabel = getElementLabel(c);
                      const pathLabel = getPathLabel(c);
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
                        {getElementLabel(c) && (
                          <span className="hsr-meta-badge">
                            {getElementIcon(c) && (
                              <img src={getElementIcon(c)} alt="" className="hsr-meta-icon" />
                            )}
                            {getElementLabel(c)}
                          </span>
                        )}
                        {getPathLabel(c) && (
                          <span className="hsr-meta-badge">
                            {getPathIcon(c) && (
                              <img src={getPathIcon(c)} alt="" className="hsr-meta-icon" />
                            )}
                            {getPathLabel(c)}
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
              <h2 id="lcs-heading">Điểm Nón Ánh Sáng (S1 – S5)</h2>
              <span className="data-count-tag">
                Hiển thị {filteredLC.length}/{lightcones.length}
              </span>
            </div>

            <div className="control-bar">
              <input
                aria-label="Tìm kiếm Light Cone"
                placeholder="Tìm theo tên Light Cone hoặc tên nhân vật..."
                value={lcSearch}
                onChange={(e) => setLcSearch(e.target.value)}
              />

              <select
                aria-label="Cột sắp xếp Light Cone"
                value={lcSort}
                onChange={(e) => setLcSort(e.target.value)}
              >
                <option value="name">Xếp theo Tên Nón</option>
                <option value="character">Xếp theo Nhân vật</option>
                {LC_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    Xếp theo {tier}
                  </option>
                ))}
              </select>

              <button type="button" onClick={() => setLcAsc((v) => !v)}>
                {lcAsc ? "Tăng dần ↑" : "Giảm dần ↓"}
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
                        Light Cone {lcSort === "name" ? (lcAsc ? "↑" : "↓") : ""}
                      </button>
                    </th>
                    <th>
                      <button
                        type="button"
                        className={`th-sort-btn ${lcSort === "character" ? "is-sorted" : ""}`}
                        onClick={() => handleLcHeaderSort("character")}
                      >
                        Nhân vật {lcSort === "character" ? (lcAsc ? "↑" : "↓") : ""}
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
                        Đang tải bảng điểm Nón Ánh Sáng...
                      </td>
                    </tr>
                  ) : filteredLC.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="data-empty-row">
                        Không tìm thấy Nón Ánh Sáng khớp từ khóa.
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
