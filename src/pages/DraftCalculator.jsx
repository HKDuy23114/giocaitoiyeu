import "../styles/calculator.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import HsrFilterIcons from "../components/HsrFilterIcons";
import ThemeToggleButton from "../components/ThemeToggleButton";
import {
  filterAndSortLightCones,
  getCharPath,
  isSignatureLightCone,
  matchesElementAndPath,
} from "../utils/hsrMeta";
import { loadBalanceSheet } from "../utils/balanceSheet";

const SAVED_TEAMS_KEY = "hsr_calc_saved_teams_v1";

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

function resolveAssetUrl(src) {
  if (!src || typeof src !== "string") return "";
  const trimmed = src.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
    return trimmed;
  }
  return `/${trimmed}`;
}

export default function DraftCalculator() {
  const [characters, setCharacters] = useState([]);
  const [lightcones, setLightcones] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [usingFallback, setUsingFallback] = useState(false);

  const [charSearch, setCharSearch] = useState("");
  const [rarityFilter, setRarityFilter] = useState("all");
  const [elementFilter, setElementFilter] = useState("all");
  const [pathFilter, setPathFilter] = useState("all");
  const [sortBy, setSortBy] = useState("name");

  const [lcSearch, setLcSearch] = useState("");
  const [draft, setDraft] = useState([null, null, null, null]);
  const [activeSlot, setActiveSlot] = useState(null);

  const [showLCModal, setShowLCModal] = useState(false);
  const [selectedLC, setSelectedLC] = useState(null);
  const [lcSlot, setLcSlot] = useState(null);

  const [cycle, setCycle] = useState(0);
  const [teamNameInput, setTeamNameInput] = useState("");
  const [savedTeams, setSavedTeams] = useState(() => readSavedTeams());
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [shareToast, setShareToast] = useState("");
  const [pendingSharePayload, setPendingSharePayload] = useState(() => {
    const param = new URLSearchParams(window.location.search).get("team");
    return param ? decodeSharePayload(param) : null;
  });

  useEffect(() => {
    document.title = "Máy Tính Cost Đội Hình — Giỏ Cải Tôi Yêu";
  }, []);

  const loadData = useCallback((signal) => {
    return loadBalanceSheet({
      signal,
      coerceNumbers: true,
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
    setConfirmClearAll(false);
  };

  const showToast = (msg) => {
    setShareToast(msg);
    setTimeout(() => {
      setShareToast((prev) => (prev === msg ? "" : prev));
    }, 2400);
  };

  const buildCurrentPayload = (customName) => ({
    n: customName,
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
    const defaultName = `Đội hình #${savedTeams.length + 1}`;
    const name = teamNameInput.trim() || defaultName;
    const payload = buildCurrentPayload(name);
    const newEntry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...payload,
      rosterCost: Number(rosterCost.toFixed(1)),
      totalPoint: Number(totalPoint.toFixed(2)),
    };
    const next = [newEntry, ...savedTeams];
    setSavedTeams(next);
    writeSavedTeams(next);
    setTeamNameInput("");
    showToast(`Đã lưu "${name}"`);
  };

  const handleLoadSavedTeam = (entry) => {
    hydrateTeamPayload(entry);
    showToast(`Đã nạp "${entry.n || "Đội hình"}"`);
  };

  const handleDeleteSavedTeam = (id) => {
    const next = savedTeams.filter((t) => t.id !== id);
    setSavedTeams(next);
    writeSavedTeams(next);
    setConfirmDeleteId(null);
  };

  const handleCopyShareLink = async (entry = null) => {
    const payload = entry
      ? { n: entry.n || "Đội hình chia sẻ", c: Number(entry.c) || 0, s: entry.s || [] }
      : buildCurrentPayload(teamNameInput.trim() || "Đội hình chia sẻ");
    if (!entry && filledCount === 0) return;
    const encoded = encodeSharePayload(payload);
    const url = new URL(window.location.href);
    url.searchParams.set("team", encoded);
    const shareUrl = url.toString();
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(entry ? `Đã copy link "${payload.n}"!` : "Đã copy link đội hình!");
    } catch {
      window.prompt("Copy link đội hình bên dưới:", shareUrl);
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
      <header className="calc-topbar">
        <div className="calc-topbar-left">
          <Link to="/" className="calc-nav-btn">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            Trang chủ
          </Link>
          <h1 className="calc-title">Máy Tính Cost Đội Hình — Giỏ Cải Tôi Yêu</h1>
        </div>

        <nav className="calc-nav-links" aria-label="Chuyển nhanh công cụ">
          <ThemeToggleButton compact />
          <Link to="/data" className="calc-nav-btn">
            Bảng điểm cân bằng
          </Link>
        </nav>
      </header>

      {usingFallback && (
        <div className="data-notice-bar" role="status">
          <span>
            Không kết nối được Google Sheets trực tuyến — đang dùng dữ liệu dự phòng cục bộ.
          </span>
          <button type="button" onClick={loadData}>
            Thử tải lại
          </button>
        </div>
      )}

      <main className="top-layout">
        {/* LEFT: 4-SLOT LINEUP & SUMMARY */}
        <section className="left-panel" aria-labelledby="team-builder-heading">
          <div className="calc-section-header">
            <h2 id="team-builder-heading">Đội Hình 4 Nhân Vật ({filledCount}/4)</h2>
            <span className="calc-section-hint">
              {activeSlot !== null
                ? `Đang chọn nhân vật thay thế cho Vị trí #${activeSlot + 1}`
                : "Bấm vào vị trí bất kỳ để thay tướng hoặc gắn Light Cone"}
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
                      <span className="calc-empty-num">Vị trí #{index + 1}</span>
                      <span className="calc-empty-hint">
                        {isSelectedTarget ? "Chọn tướng bên phải" : "Trống"}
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
                    aria-label={`Vị trí #${index + 1}: ${char.characterName}`}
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
                        aria-label={`Tinh Hồn của ${char.characterName}`}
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
                      {char.lightConeImage ? (
                        <div className="calc-lc-row">
                          <button
                            type="button"
                            className="calc-lc-trigger"
                            title="Đổi hoặc gỡ Nón Ánh Sáng"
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

                          <div className="calc-lc-meta">
                            <select
                              aria-label={`Tích Tầng Light Cone của ${char.characterName}`}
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
                            <span className="calc-cost-badge">+{lcPoint.toFixed(1)}</span>
                          </div>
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
                          + Gắn Light Cone
                        </button>
                      )}

                      <div className="calc-char-name" title={char.characterName}>
                        {char.characterName}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeCharacter(index)}
                    className="slot-delete"
                  >
                    Gỡ {char.characterName}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="calc-summary-panel">
            <div className="calc-summary-row">
              <span className="calc-summary-label">
                Cost Đội Hình (Nhân vật + Light Cone)
              </span>
              <span className="calc-summary-num">{rosterCost.toFixed(1)}</span>
            </div>

            <div className="calc-summary-row">
              <label htmlFor="calc-cycle-input" className="calc-summary-label">
                Số Cycle sử dụng (× 5 Cost / Cycle)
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

            <div className="calc-total-footer">
              <div className="calc-total-block">
                <span className="calc-total-caption">
                  Tổng quy đổi ({rosterCost.toFixed(1)} Cost + {safeCycle} Cycle × 5)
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
                  Lưu team
                </button>

                {confirmClearAll ? (
                  <>
                    <button
                      type="button"
                      className="calc-saved-del-confirm"
                      onClick={clearAll}
                    >
                      Xác nhận xóa
                    </button>
                    <button
                      type="button"
                      className="calc-saved-cancel"
                      onClick={() => setConfirmClearAll(false)}
                    >
                      Hủy
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    disabled={filledCount === 0 && safeCycle === 0}
                    className="clear-btn"
                  >
                    Xóa toàn bộ đội hình
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="calc-saved-panel">
            <div className="calc-saved-header">
              <h3>Đội Hình Đã Lưu ({savedTeams.length})</h3>
              {shareToast && <span className="calc-toast-msg">{shareToast}</span>}
            </div>

            <div className="calc-save-row">
              <input
                type="text"
                className="calc-save-input"
                aria-label="Tên đội hình để lưu"
                placeholder="Đặt tên đội hình trước khi bấm Lưu team (tùy chọn)..."
                value={teamNameInput}
                maxLength={40}
                onChange={(e) => setTeamNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filledCount > 0) handleSaveTeam();
                }}
              />
            </div>

            {savedTeams.length === 0 ? (
              <p className="calc-saved-empty">
                Chưa có đội hình nào được lưu trên trình duyệt này.
              </p>
            ) : (
              <div className="calc-saved-list">
                {savedTeams.map((entry) => {
                  const slots = (entry.s || []).filter(Boolean);
                  const isConfirming = confirmDeleteId === entry.id;
                  return (
                    <div key={entry.id} className="calc-saved-item">
                      <div className="calc-saved-info">
                        <span className="calc-saved-title">
                          {entry.n || "Đội hình"} — {Number(entry.totalPoint ?? 0).toFixed(2)} đ
                          {Number(entry.c) > 0 ? ` (${entry.c} Cycle)` : ""}
                        </span>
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
                      </div>
                      <div className="calc-saved-actions">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              className="calc-saved-del-confirm"
                              onClick={() => handleDeleteSavedTeam(entry.id)}
                            >
                              Xác nhận
                            </button>
                            <button
                              type="button"
                              className="calc-saved-cancel"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Hủy
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="calc-saved-load"
                              onClick={() => handleLoadSavedTeam(entry)}
                            >
                              Nạp
                            </button>
                            <button
                              type="button"
                              className="calc-saved-link"
                              aria-label={`Copy link ${entry.n || "đội hình"}`}
                              onClick={() => handleCopyShareLink(entry)}
                            >
                              Link
                            </button>
                            <button
                              type="button"
                              className="calc-saved-del"
                              aria-label={`Xóa ${entry.n || "đội hình"}`}
                              onClick={() => setConfirmDeleteId(entry.id)}
                            >
                              Xóa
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
        </section>

        {/* RIGHT: CHARACTER POOL */}
        <section className="char-panel" aria-labelledby="calc-pool-heading">
          <div className="calc-section-header">
            <h2 id="calc-pool-heading">Kho Nhân Vật ({filteredCharacters.length})</h2>
          </div>

          <div className="calc-filter-bar">
            <input
              type="text"
              aria-label="Tìm nhân vật"
              placeholder="Tìm tên nhân vật..."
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
              { id: "all", label: "Tất cả" },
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
              aria-label="Sắp xếp nhân vật"
              className="calc-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="name">Tên A → Z</option>
            </select>
          </div>

          <div className="char-grid">
            {isLoading ? (
              <p style={{ gridColumn: "1 / -1", color: "#94a3b8" }}>
                Đang tải danh sách nhân vật...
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
              Gắn Nón Ánh Sáng {modalOwnerName ? `cho ${modalOwnerName}` : ""}
            </h2>

            <input
              type="text"
              aria-label="Tìm kiếm Light Cone"
              placeholder="Tìm theo tên Light Cone hoặc tên nhân vật..."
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
                <p>Không dùng / Gỡ Nón</p>
                <span className="calc-lc-owner">0.0 Cost</span>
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
                    {isSig && <span className="calc-lc-sig">Trấn</span>}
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
                Hủy
              </button>
              <button
                type="button"
                className="calc-btn-confirm"
                disabled={!selectedLC}
                onClick={() => applyLC(selectedLC)}
              >
                Xác nhận gắn Nón
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
