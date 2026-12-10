import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../context/LanguageContext";
import {
  getInitialBanWheelNames,
  loadBanWheelList,
  resolveBanListCharacters,
} from "../utils/banListSheet";
import "../styles/gacha.css";

const TWO_PI = Math.PI * 2;
const WHEEL_CSS_SIZE = 420;
const IDLE_ROTATION_RAD_PER_SEC = 0.16;
const POST_LAND_HOLD_SIDE_MS = 3200;
const POST_LAND_HOLD_BAN_MS = 1400;
const SOUND_PREF_KEY = "hsr_gacha_sound_v1";

const DEFAULT_SIDE_PATTERN = [
  "team1",
  "team2",
  "team1",
  "team2",
  "team1",
  "team2",
  "team1",
  "team2",
];

const BAN_SLICE_PALETTE = [
  { fill: "#101624", activeFill: "rgba(216, 178, 92, 0.24)" },
  { fill: "#172033", activeFill: "rgba(216, 178, 92, 0.24)" },
  { fill: "#1d192b", activeFill: "rgba(216, 178, 92, 0.24)" },
];

function getBanSliceColors(index, total) {
  if (total <= 1) return BAN_SLICE_PALETTE[0];
  let toneIndex = index % 3;
  if (index === total - 1 && toneIndex === 0) {
    toneIndex = 1;
  }
  return BAN_SLICE_PALETTE[toneIndex];
}

function cryptoRandomFloat() {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

function cryptoRandomIndex(length) {
  if (length <= 1) return 0;
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    const limit = Math.floor(4294967296 / length) * length;
    let val = 0;
    do {
      window.crypto.getRandomValues(arr);
      val = arr[0];
    } while (val >= limit);
    return val % length;
  }
  return Math.floor(Math.random() * length);
}

function shuffleItems(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = cryptoRandomIndex(i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function getSliceIndexAtPointer(rotation, count) {
  if (count <= 0) return -1;
  const sliceArc = TWO_PI / count;
  const norm = (((-rotation) % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.min(count - 1, Math.floor(norm / sliceArc));
}

function truncateCanvasText(ctx, text, maxWidth) {
  if (!text) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, mid)}…`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low > 0 ? `${text.slice(0, low)}…` : "";
}

export default function HostGachaModal({
  initialTab = "side",
  team1Name,
  team2Name,
  characters,
  bosses = [],
  bannedCharacters,
  banMode,
  canSwapSides,
  isLocked,
  onSwapSides,
  onApplyGlobalBans,
  onToggleSingleGlobalBan,
  onRemoveGlobalBan,
  onApplyRemainingBosses,
  onClose,
}) {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState(
    initialTab === "ban" ? "ban" : initialTab === "boss" ? "boss" : "side"
  );
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) !== "0";
    } catch {
      return true;
    }
  });

  // Ban list state (instant 0ms init from memory/localStorage/season snapshot)
  const [banNames, setBanNames] = useState(() => getInitialBanWheelNames());
  const [sidePattern, setSidePattern] = useState(DEFAULT_SIDE_PATTERN);
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [syncNotice, setSyncNotice] = useState("");
  const [showPoolList, setShowPoolList] = useState(false);

  // Spin results state (only updated at start/end of spin — zero setState per animation frame!)
  const [isSpinning, setIsSpinning] = useState(false);
  const [hasLanded, setHasLanded] = useState(false);
  const [landedIndex, setLandedIndex] = useState(0);
  const [sideWinnerName, setSideWinnerName] = useState("");
  const [sideAppliedNotice, setSideAppliedNotice] = useState("");
  const [spunBans, setSpunBans] = useState([]);
  const [bossPool, setBossPool] = useState(() => (Array.isArray(bosses) ? bosses : []));
  const [bannedBoss, setBannedBoss] = useState(null);
  const [bossAppliedNotice, setBossAppliedNotice] = useState("");

  const canvasRef = useRef(null);
  const offscreenWheelRef = useRef(null);
  const readoutNameRef = useRef(null);
  const readoutSwatchRef = useRef(null);
  const rotationRef = useRef(0);
  const rafRef = useRef(0);
  const idleRafRef = useRef(0);
  const audioCtxRef = useRef(null);
  const lastTickSliceRef = useRef(-1);

  // Close on Escape when not mid-spin
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !isSpinning) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isSpinning, onClose]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (idleRafRef.current) cancelAnimationFrame(idleRafRef.current);
    };
  }, []);

  const playTickSound = useCallback(() => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.02);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.024);
    } catch {
      // Ignore Web Audio restrictions
    }
  }, [soundEnabled]);

  const playWinSound = useCallback(() => {
    if (!soundEnabled || typeof window === "undefined") return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + idx * 0.065;
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.06, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.22);
      });
    } catch {
      // Ignore Web Audio restrictions
    }
  }, [soundEnabled]);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_PREF_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const allBanChars = useMemo(
    () => resolveBanListCharacters(banNames, characters),
    [banNames, characters]
  );

  const activeGlobalBanSet = useMemo(() => {
    if (banMode !== "global" || !Array.isArray(bannedCharacters)) return new Set();
    return new Set(bannedCharacters.map((c) => c?.characterName).filter(Boolean));
  }, [banMode, bannedCharacters]);

  const spunNameSet = useMemo(
    () => new Set(spunBans.map((c) => c.characterName)),
    [spunBans]
  );

  const remainingBanChars = useMemo(
    () =>
      allBanChars.filter(
        (c) => !spunNameSet.has(c.characterName) && !activeGlobalBanSet.has(c.characterName)
      ),
    [allBanChars, spunNameSet, activeGlobalBanSet]
  );

  const sideSlices = useMemo(
    () =>
      sidePattern.map((sideKey, i) => {
        const isBlue = sideKey === "team1";
        return {
          key: `side-${i}-${sideKey}`,
          label: isBlue ? team1Name : team2Name,
          sideKey,
          fill: isBlue ? "#16357a" : "#7f142d",
          activeFill: isBlue ? "rgba(56, 189, 248, 0.22)" : "rgba(244, 63, 94, 0.22)",
        };
      }),
    [sidePattern, team1Name, team2Name]
  );

  const banSlices = useMemo(
    () =>
      remainingBanChars.map((char, idx) => {
        const colors = getBanSliceColors(idx, remainingBanChars.length);
        return {
          key: char.characterName,
          label: char.characterName,
          character: char,
          fill: colors.fill,
          activeFill: colors.activeFill,
        };
      }),
    [remainingBanChars]
  );

  const bossSlices = useMemo(
    () =>
      bossPool.map((boss, idx) => {
        const colors = getBanSliceColors(idx, bossPool.length);
        return {
          key: boss.name,
          label: boss.name,
          boss,
          fill: colors.fill,
          activeFill: colors.activeFill,
        };
      }),
    [bossPool]
  );

  const activeSlices =
    activeTab === "side"
      ? sideSlices
      : activeTab === "boss"
      ? bossSlices
      : banSlices;

  // Pre-bake static wheel slices + radial labels ONCE onto an offscreen canvas whenever slices change
  const bakeStaticWheelBitmap = useCallback(() => {
    if (typeof document === "undefined") return null;
    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const targetPx = Math.round(WHEEL_CSS_SIZE * dpr);

    let offscreen = offscreenWheelRef.current;
    if (!offscreen) {
      offscreen = document.createElement("canvas");
      offscreenWheelRef.current = offscreen;
    }
    if (offscreen.width !== targetPx || offscreen.height !== targetPx) {
      offscreen.width = targetPx;
      offscreen.height = targetPx;
    }

    const ctx = offscreen.getContext("2d");
    if (!ctx) return null;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, WHEEL_CSS_SIZE, WHEEL_CSS_SIZE);

    const cx = WHEEL_CSS_SIZE / 2;
    const cy = WHEEL_CSS_SIZE / 2;
    const outerRadius = WHEEL_CSS_SIZE / 2 - 8;
    const innerHubRadius = 40;
    const count = activeSlices.length;

    // Outer bezel
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius + 4, 0, TWO_PI);
    ctx.fillStyle = "#0b0f19";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#d8b25c";
    ctx.stroke();

    if (count === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius, 0, TWO_PI);
      ctx.fillStyle = "#111623";
      ctx.fill();
      ctx.restore();
      return offscreen;
    }

    const sliceArc = TWO_PI / count;
    const isDense = count > 22;
    const fontSize = count <= 10 ? 14 : count <= 20 ? 12 : 11;
    const maxTextWidth = outerRadius - innerHubRadius - 26;

    for (let i = 0; i < count; i += 1) {
      const slice = activeSlices[i];
      const start = i * sliceArc;
      const end = start + sliceArc;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, outerRadius, start, end);
      ctx.closePath();
      ctx.fillStyle = slice.fill;
      ctx.fill();

      ctx.lineWidth = count > 28 ? 0.9 : 1.2;
      ctx.strokeStyle = "rgba(216, 178, 92, 0.34)";
      ctx.stroke();

      const mid = start + sliceArc * 0.5;
      const pipRadius = outerRadius - 9;
      ctx.beginPath();
      ctx.arc(
        cx + Math.cos(mid) * pipRadius,
        cy + Math.sin(mid) * pipRadius,
        isDense ? 2 : 3,
        0,
        TWO_PI
      );
      ctx.fillStyle = "rgba(216, 178, 92, 0.72)";
      ctx.fill();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid);
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.font = `600 ${fontSize}px "Be Vietnam Pro", system-ui, sans-serif`;
      ctx.fillStyle = "#f8fafc";
      const fitted = truncateCanvasText(ctx, slice.label, maxTextWidth);
      ctx.fillText(fitted, outerRadius - 18, 0);
      ctx.restore();
    }

    ctx.restore();
    return offscreen;
  }, [activeSlices]);

  // Fast 1-blit GPU draw per frame during spin (0 text layout or loop work per frame)
  const renderWheelFrame = useCallback(
    (rotationAngle, highlightIdx) => {
      const canvas = canvasRef.current;
      const offscreen = offscreenWheelRef.current;
      if (!canvas || !offscreen) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const targetPx = Math.round(WHEEL_CSS_SIZE * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      const cx = WHEEL_CSS_SIZE / 2;
      const cy = WHEEL_CSS_SIZE / 2;
      const outerRadius = WHEEL_CSS_SIZE / 2 - 8;
      const innerHubRadius = 40;
      const count = activeSlices.length;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, WHEEL_CSS_SIZE, WHEEL_CSS_SIZE);

      // Blit pre-rendered wheel disc rotated by rotationAngle
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotationAngle);
      ctx.drawImage(offscreen, -cx, -cy, WHEEL_CSS_SIZE, WHEEL_CSS_SIZE);
      ctx.restore();

      // Highlight only the single active slice under the pointer
      if (count > 0 && highlightIdx >= 0 && highlightIdx < count) {
        const sliceArc = TWO_PI / count;
        const start = rotationAngle + highlightIdx * sliceArc;
        const end = start + sliceArc;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, outerRadius, start, end);
        ctx.closePath();
        ctx.fillStyle = activeSlices[highlightIdx].activeFill;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "rgba(243, 215, 150, 0.95)";
        ctx.stroke();
      }

      // Inner hub collar
      ctx.beginPath();
      ctx.arc(cx, cy, innerHubRadius, 0, TWO_PI);
      ctx.fillStyle = "#090b10";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(216, 178, 92, 0.65)";
      ctx.stroke();

      ctx.restore();
    },
    [activeSlices]
  );

  // Sync live DOM readout text without triggering React re-renders
  const updateLiveReadoutDom = useCallback(
    (sliceIdx) => {
      const slice =
        activeSlices.length > 0 && sliceIdx >= 0
          ? activeSlices[Math.min(sliceIdx, activeSlices.length - 1)]
          : null;
      if (readoutNameRef.current) {
        readoutNameRef.current.textContent =
          slice?.label || (activeTab === "side" ? team1Name : "—");
      }
      if (readoutSwatchRef.current && activeTab === "side") {
        const isBlue = (slice?.sideKey || "team1") === "team1";
        readoutSwatchRef.current.className = `gacha-pointer-swatch ${
          isBlue ? "is-blue" : "is-red"
        }`;
      }
    },
    [activeSlices, activeTab, team1Name]
  );

  // Rebake static bitmap & run gentle ambient rotation whenever idle ("khi treo")
  useEffect(() => {
    if (isSpinning) return undefined;

    bakeStaticWheelBitmap();
    const count = activeSlices.length;
    const initialIdx = Math.max(0, getSliceIndexAtPointer(rotationRef.current, count));

    if (hasLanded) {
      renderWheelFrame(
        rotationRef.current,
        activeTab === "side" ? landedIndex : -1
      );
    } else {
      renderWheelFrame(rotationRef.current, initialIdx);
      updateLiveReadoutDom(initialIdx);
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    if (count <= 1 || prefersReducedMotion) {
      return undefined;
    }

    let prevTime = 0;
    let prevIdleSlice = initialIdx;
    let cancelled = false;

    const tickIdle = (now) => {
      if (cancelled) return;
      if (prevTime === 0 || (typeof document !== "undefined" && document.hidden)) {
        prevTime = now;
        idleRafRef.current = requestAnimationFrame(tickIdle);
        return;
      }

      const dtSec = Math.min(0.064, Math.max(0, (now - prevTime) / 1000));
      prevTime = now;
      rotationRef.current =
        (rotationRef.current + dtSec * IDLE_ROTATION_RAD_PER_SEC) % TWO_PI;

      if (hasLanded) {
        renderWheelFrame(rotationRef.current, -1);
      } else {
        const liveIdx = getSliceIndexAtPointer(rotationRef.current, count);
        if (liveIdx !== prevIdleSlice) {
          prevIdleSlice = liveIdx;
          updateLiveReadoutDom(liveIdx);
        }
        renderWheelFrame(rotationRef.current, liveIdx);
      }

      idleRafRef.current = requestAnimationFrame(tickIdle);
    };

    let holdTimerId = 0;
    if (hasLanded) {
      const holdMs =
        activeTab === "side" ? POST_LAND_HOLD_SIDE_MS : POST_LAND_HOLD_BAN_MS;
      holdTimerId = window.setTimeout(() => {
        if (!cancelled) {
          idleRafRef.current = requestAnimationFrame(tickIdle);
        }
      }, holdMs);
    } else {
      idleRafRef.current = requestAnimationFrame(tickIdle);
    }

    return () => {
      cancelled = true;
      if (holdTimerId) clearTimeout(holdTimerId);
      if (idleRafRef.current) {
        cancelAnimationFrame(idleRafRef.current);
        idleRafRef.current = 0;
      }
    };
  }, [
    activeSlices,
    activeTab,
    isSpinning,
    hasLanded,
    landedIndex,
    bakeStaticWheelBitmap,
    renderWheelFrame,
    updateLiveReadoutDom,
  ]);

  const handleSwitchTab = (nextTab) => {
    if (isSpinning || nextTab === activeTab) return;
    rotationRef.current = 0;
    setHasLanded(false);
    setLandedIndex(0);
    setActiveTab(nextTab);
  };

  const handleShuffleList = () => {
    if (isSpinning) return;
    rotationRef.current = 0;
    setHasLanded(false);
    setLandedIndex(0);
    if (activeTab === "side") {
      setSidePattern((prev) => shuffleItems(prev));
    } else if (activeTab === "boss") {
      setBossPool((prev) => shuffleItems(prev));
    } else {
      setBanNames((prev) => shuffleItems(prev));
    }
  };

  const startSpin = () => {
    const count = activeSlices.length;
    if (isSpinning || count === 0) return;

    if (idleRafRef.current) {
      cancelAnimationFrame(idleRafRef.current);
      idleRafRef.current = 0;
    }

    // Ensure bitmap is fresh before animation loop starts
    bakeStaticWheelBitmap();

    const winningIdx = cryptoRandomIndex(count);
    const targetSlice = activeSlices[winningIdx];
    const sliceArc = TWO_PI / count;
    const intraSliceOffset = 0.16 + cryptoRandomFloat() * 0.68;
    const desiredMod =
      (((-(winningIdx + intraSliceOffset) * sliceArc) % TWO_PI) + TWO_PI) % TWO_PI;

    const startRotation = rotationRef.current;
    const currentMod = ((startRotation % TWO_PI) + TWO_PI) % TWO_PI;
    let forwardDelta = desiredMod - currentMod;
    if (forwardDelta <= 0) forwardDelta += TWO_PI;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    const extraSpins = prefersReducedMotion ? 1 : 6 + cryptoRandomIndex(3);
    const totalRotationDelta = forwardDelta + extraSpins * TWO_PI;
    const targetRotation = startRotation + totalRotationDelta;
    const durationMs = prefersReducedMotion ? 420 : 4400;

    setIsSpinning(true);
    setHasLanded(false);
    if (activeTab === "side") {
      setSideAppliedNotice("");
    }
    const initialIdx = getSliceIndexAtPointer(startRotation, count);
    lastTickSliceRef.current = initialIdx;
    updateLiveReadoutDom(initialIdx);

    const startTime = performance.now();

    const step = (now) => {
      const elapsed = Math.max(0, now - startTime);
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 4.2);
      const currentAngle = startRotation + totalRotationDelta * eased;
      rotationRef.current = currentAngle;

      const liveIdx = getSliceIndexAtPointer(currentAngle, count);
      if (liveIdx !== lastTickSliceRef.current) {
        lastTickSliceRef.current = liveIdx;
        updateLiveReadoutDom(liveIdx);
        playTickSound();
      }

      renderWheelFrame(currentAngle, liveIdx);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
        return;
      }

      rotationRef.current = targetRotation % TWO_PI;
      setIsSpinning(false);
      setHasLanded(true);
      setLandedIndex(winningIdx);
      updateLiveReadoutDom(winningIdx);
      renderWheelFrame(rotationRef.current, winningIdx);
      playWinSound();

      if (activeTab === "side") {
        setSideWinnerName(targetSlice.label);
      } else if (activeTab === "boss" && targetSlice.boss) {
        setBannedBoss(targetSlice.boss);
        setBossAppliedNotice("");
      } else if (targetSlice.character) {
        setSpunBans((prev) => {
          if (
            prev.some((c) => c.characterName === targetSlice.character.characterName)
          ) {
            return prev;
          }
          return [...prev, targetSlice.character];
        });
      }
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const handleChooseWinnerSide = (chosenSide) => {
    if (!sideWinnerName || !canSwapSides) return;
    if (chosenSide === "blue") {
      if (team1Name !== sideWinnerName) {
        onSwapSides();
      }
      setSideAppliedNotice(t("gacha.sideAppliedBlue", { team: sideWinnerName }));
    } else {
      if (team2Name !== sideWinnerName) {
        onSwapSides();
      }
      setSideAppliedNotice(t("gacha.sideAppliedRed", { team: sideWinnerName }));
    }
  };

  const handleManualSwap = () => {
    if (!canSwapSides) return;
    onSwapSides();
    setSideAppliedNotice("");
  };

  const handleRefreshBanSheet = async () => {
    if (isSyncingSheet || isSpinning) return;
    setIsSyncingSheet(true);
    setSyncNotice("");
    try {
      const res = await loadBanWheelList({ forceRefresh: true });
      if (Array.isArray(res?.names) && res.names.length > 0) {
        setBanNames(res.names);
        setSyncNotice(t("gacha.syncedToast", { count: res.names.length }));
      }
    } catch {
      // Keep current cached list on error
    } finally {
      setIsSyncingSheet(false);
    }
  };

  const handleResetBanWheel = () => {
    if (isSpinning) return;
    setSpunBans([]);
    setHasLanded(false);
    rotationRef.current = 0;
  };

  const handleDiscardSpunChar = (charName) => {
    if (isSpinning) return;
    setSpunBans((prev) => prev.filter((c) => c.characterName !== charName));
    if (activeGlobalBanSet.has(charName) && !isLocked) {
      onRemoveGlobalBan(charName);
    }
  };

  const latestSpunBan = spunBans.length > 0 ? spunBans[spunBans.length - 1] : null;
  const idleSlice =
    activeSlices.length > 0
      ? activeSlices[Math.min(landedIndex, activeSlices.length - 1)]
      : null;

  const initialReadoutText =
    activeTab === "side"
      ? hasLanded && sideWinnerName
        ? sideWinnerName
        : idleSlice?.label || team1Name
      : activeTab === "boss"
      ? hasLanded && bannedBoss
        ? bannedBoss.name
        : idleSlice?.label || "—"
      : hasLanded && latestSpunBan
      ? latestSpunBan.characterName
      : idleSlice?.label || "—";

  const remainingBosses = useMemo(() => {
    if (!bannedBoss) return [];
    return (Array.isArray(bosses) ? bosses : []).filter(
      (b) => b.name !== bannedBoss.name
    );
  }, [bosses, bannedBoss]);

  const initialReadoutIsBlue =
    activeTab === "side" ? initialReadoutText === team1Name : false;

  const pairCandidate = spunBans.slice(-2);

  return (
    <div
      className="gacha-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="host-gacha-modal-title"
      onClick={() => {
        if (!isSpinning) onClose();
      }}
    >
      <div className="gacha-modal-shell" onClick={(e) => e.stopPropagation()}>
        {/* HEADER */}
        <header className="gacha-modal-header">
          <div className="gacha-modal-title-wrap">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--accent-gold)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <circle cx="12" cy="12" r="2.5" />
              <path d="M12 3v6.5M12 14.5V21M3 12h6.5M14.5 12H21" />
            </svg>
            <h3 id="host-gacha-modal-title" className="gacha-modal-title">
              {t("gacha.modalTitle")}
            </h3>
          </div>

          <div className="gacha-header-controls">
            <div className="gacha-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "side"}
                className={`gacha-tab-btn ${activeTab === "side" ? "is-active" : ""}`}
                disabled={isSpinning}
                onClick={() => handleSwitchTab("side")}
              >
                {t("gacha.tabSide")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "ban"}
                className={`gacha-tab-btn ${activeTab === "ban" ? "is-active" : ""}`}
                disabled={isSpinning}
                onClick={() => handleSwitchTab("ban")}
              >
                {t("gacha.tabBan", {
                  remaining: remainingBanChars.length,
                  total: allBanChars.length,
                })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "boss"}
                className={`gacha-tab-btn ${activeTab === "boss" ? "is-active" : ""}`}
                disabled={isSpinning}
                onClick={() => handleSwitchTab("boss")}
              >
                {t("gacha.tabBoss", { count: bossPool.length })}
              </button>
            </div>

            <button
              type="button"
              className="gacha-icon-btn"
              onClick={toggleSound}
              title={t("gacha.soundToggleTitle")}
            >
              {soundEnabled ? (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                </svg>
              ) : (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              )}
              <span>{soundEnabled ? t("gacha.soundOn") : t("gacha.soundOff")}</span>
            </button>

            <button
              type="button"
              className="gacha-close-btn"
              onClick={onClose}
              disabled={isSpinning}
              aria-label={t("common.closeDialog")}
              title={t("common.close")}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </header>

        {/* BODY */}
        <div className="gacha-modal-body">
          {/* LEFT: WHEEL STAGE */}
          <div className="gacha-wheel-pane">
            <div className="gacha-wheel-stage">
              <canvas
                ref={canvasRef}
                className="gacha-wheel-canvas"
                aria-hidden="true"
              />
              <div className="gacha-wheel-pointer" aria-hidden="true">
                <svg width="34" height="28" viewBox="0 0 34 28" fill="none">
                  <path
                    d="M2 14L31 2V26L2 14Z"
                    fill="#facc15"
                    stroke="#090b10"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <button
                type="button"
                className="gacha-wheel-hub-btn"
                disabled={isSpinning || activeSlices.length === 0}
                onClick={startSpin}
              >
                {isSpinning ? t("gacha.centerSpinning") : t("gacha.centerSpin")}
              </button>
            </div>

            {/* ULTRA-LIGHTWEIGHT TEXT-ONLY POINTER READOUT (ZERO IMAGES / ZERO COST TAGS) */}
            <div
              className={`gacha-pointer-readout ${
                hasLanded && !isSpinning ? "is-landed" : ""
              }`}
              aria-live="polite"
            >
              <div className="gacha-pointer-left">
                {activeTab === "side" && (
                  <span
                    ref={readoutSwatchRef}
                    className={`gacha-pointer-swatch ${
                      initialReadoutIsBlue ? "is-blue" : "is-red"
                    }`}
                    aria-hidden="true"
                  />
                )}

                <div className="gacha-pointer-text">
                  <span className="gacha-pointer-status">
                    {isSpinning
                      ? t("gacha.pointerSpinning")
                      : hasLanded
                      ? t("gacha.pointerLanded")
                      : t("gacha.pointerIdle")}
                  </span>
                  <span ref={readoutNameRef} className="gacha-pointer-name">
                    {initialReadoutText}
                  </span>
                </div>
              </div>

              {activeTab === "side" && (
                <span className="gacha-pointer-meta">50% / 50%</span>
              )}
            </div>
          </div>

          {/* RIGHT: TASK CONTROLS */}
          <div className="gacha-control-pane">
            {activeTab === "side" ? (
              <>
                <div className="gacha-section-head">
                  <h4 className="gacha-section-title">{t("gacha.sideHeading")}</h4>
                  <p className="gacha-section-desc">{t("gacha.sideDesc")}</p>
                </div>

                <div className="gacha-sides-overview">
                  <div className="gacha-side-slot is-blue">
                    <span className="gacha-side-role">{t("gacha.blueSideLabel")}</span>
                    <span className="gacha-side-team" title={team1Name}>
                      {team1Name}
                    </span>
                  </div>
                  <div className="gacha-side-slot is-red">
                    <span className="gacha-side-role">{t("gacha.redSideLabel")}</span>
                    <span className="gacha-side-team" title={team2Name}>
                      {team2Name}
                    </span>
                  </div>
                </div>

                <div className="gacha-primary-row">
                  <button
                    type="button"
                    className="gacha-spin-cta"
                    disabled={isSpinning}
                    onClick={startSpin}
                  >
                    {isSpinning
                      ? t("gacha.spinningBtn")
                      : sideWinnerName
                      ? t("gacha.respinSideBtn")
                      : t("gacha.spinSideBtn")}
                  </button>

                  <button
                    type="button"
                    className="gacha-secondary-btn"
                    disabled={isSpinning}
                    title={t("gacha.shuffleListTitle")}
                    onClick={handleShuffleList}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="16 3 21 3 21 8" />
                      <line x1="4" y1="20" x2="21" y2="3" />
                      <polyline points="21 16 21 21 16 21" />
                      <line x1="15" y1="15" x2="21" y2="21" />
                      <line x1="4" y1="4" x2="9" y2="9" />
                    </svg>
                    {t("gacha.shuffleListBtn")}
                  </button>

                  <button
                    type="button"
                    className="gacha-secondary-btn"
                    disabled={isSpinning || !canSwapSides}
                    onClick={handleManualSwap}
                  >
                    {t("gacha.manualSwapBtn")}
                  </button>
                </div>

                {!canSwapSides && (
                  <p className="gacha-lock-warning" role="status">
                    {t("gacha.swapLockedHint")}
                  </p>
                )}

                {sideWinnerName && !isSpinning && (
                  <div className="gacha-winner-block" role="region">
                    <p className="gacha-winner-headline">
                      {t("gacha.sideWinnerTitle", { team: sideWinnerName })}
                    </p>
                    <p className="gacha-winner-sub">
                      {t("gacha.sideWinnerPrompt", { team: sideWinnerName })}
                    </p>

                    <div className="gacha-side-choice-row">
                      <button
                        type="button"
                        className="gacha-pick-side-btn pick-blue"
                        disabled={!canSwapSides}
                        onClick={() => handleChooseWinnerSide("blue")}
                      >
                        {t("gacha.pickBlueBtn", { team: sideWinnerName })}
                      </button>
                      <button
                        type="button"
                        className="gacha-pick-side-btn pick-red"
                        disabled={!canSwapSides}
                        onClick={() => handleChooseWinnerSide("red")}
                      >
                        {t("gacha.pickRedBtn", { team: sideWinnerName })}
                      </button>
                    </div>

                    {sideAppliedNotice && (
                      <p className="gacha-feedback-note" role="status">
                        {sideAppliedNotice}
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : activeTab === "boss" ? (
              <>
                <div className="gacha-section-head">
                  <h4 className="gacha-section-title">{t("gacha.bossHeading")}</h4>
                  <p className="gacha-section-desc">{t("gacha.bossDesc")}</p>
                </div>

                <div className="gacha-primary-row">
                  <button
                    type="button"
                    className="gacha-spin-cta"
                    disabled={isSpinning || bossSlices.length === 0}
                    onClick={startSpin}
                  >
                    {isSpinning
                      ? t("gacha.spinningBtn")
                      : bannedBoss
                      ? t("gacha.respinBossBtn")
                      : t("gacha.spinBossBtn")}
                  </button>

                  <button
                    type="button"
                    className="gacha-secondary-btn"
                    disabled={isSpinning || bossPool.length <= 1}
                    title={t("gacha.shuffleListTitle")}
                    onClick={handleShuffleList}
                  >
                    {t("gacha.shuffleListBtn")}
                  </button>
                </div>

                {isLocked && (
                  <p className="gacha-lock-warning" role="status">
                    {t("gacha.bossLockedHint")}
                  </p>
                )}

                {bannedBoss && !isSpinning && (
                  <div className="gacha-winner-block" role="region">
                    <p className="gacha-winner-headline">
                      {t("gacha.bossBannedTitle", { boss: bannedBoss.name })}
                    </p>
                    <p className="gacha-winner-sub">
                      {t("gacha.bossRemainingLabel", {
                        bosses: remainingBosses.map((b) => b.name).join(" • "),
                      })}
                    </p>

                    <div className="gacha-side-choice-row">
                      <button
                        type="button"
                        className="gacha-apply-pair-btn"
                        disabled={isLocked || !onApplyRemainingBosses || remainingBosses.length === 0}
                        onClick={() => {
                          onApplyRemainingBosses?.(remainingBosses);
                          setBossAppliedNotice(
                            t("gacha.bossAppliedNotice", {
                              bosses: remainingBosses.map((b) => b.name).join(" & "),
                            })
                          );
                        }}
                      >
                        {t("gacha.applyRemainingBossesBtn")}
                      </button>
                    </div>

                    {bossAppliedNotice && (
                      <p className="gacha-feedback-note" role="status">
                        {bossAppliedNotice}
                      </p>
                    )}
                  </div>
                )}

                <div className="gacha-pool-chips" style={{ marginTop: "8px" }}>
                  {bossPool.map((b) => (
                    <span
                      key={b.name}
                      className="gacha-pool-chip"
                      style={
                        bannedBoss?.name === b.name
                          ? {
                              borderColor: "rgba(244, 63, 94, 0.55)",
                              color: "#fda4af",
                              textDecoration: "line-through",
                            }
                          : undefined
                      }
                    >
                      {b.name}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="gacha-section-head">
                  <h4 className="gacha-section-title">{t("gacha.banHeading")}</h4>
                  <p className="gacha-section-desc">{t("gacha.banDesc")}</p>
                </div>

                <div className="gacha-ban-toolbar">
                  <span className="gacha-pool-count">
                    {t("gacha.poolCountLabel", {
                      remaining: remainingBanChars.length,
                      total: allBanChars.length,
                    })}
                  </span>

                  <div className="gacha-ban-toolbar-actions">
                    <button
                      type="button"
                      className="gacha-mini-btn"
                      disabled={isSpinning || remainingBanChars.length <= 1}
                      title={t("gacha.shuffleListTitle")}
                      onClick={handleShuffleList}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="16 3 21 3 21 8" />
                        <line x1="4" y1="20" x2="21" y2="3" />
                        <polyline points="21 16 21 21 16 21" />
                        <line x1="15" y1="15" x2="21" y2="21" />
                        <line x1="4" y1="4" x2="9" y2="9" />
                      </svg>
                      {t("gacha.shuffleListBtn")}
                    </button>
                    <button
                      type="button"
                      className="gacha-mini-btn"
                      disabled={isSpinning || spunBans.length === 0}
                      onClick={handleResetBanWheel}
                    >
                      {t("gacha.resetWheelBtn")}
                    </button>
                    <button
                      type="button"
                      className="gacha-mini-btn"
                      disabled={isSpinning || isSyncingSheet}
                      onClick={handleRefreshBanSheet}
                    >
                      {isSyncingSheet
                        ? t("gacha.syncingSheetBtn")
                        : t("gacha.syncSheetBtn")}
                    </button>
                  </div>
                </div>

                {syncNotice && (
                  <p className="gacha-feedback-note" role="status">
                    {syncNotice}
                  </p>
                )}

                <div className="gacha-primary-row">
                  <button
                    type="button"
                    className="gacha-spin-cta"
                    disabled={isSpinning || remainingBanChars.length === 0}
                    onClick={startSpin}
                  >
                    {isSpinning
                      ? t("gacha.spinningBtn")
                      : spunBans.length > 0
                      ? t("gacha.spinNextBanBtn")
                      : t("gacha.spinBanBtn")}
                  </button>

                  {pairCandidate.length > 0 && (
                    <button
                      type="button"
                      className="gacha-apply-pair-btn"
                      disabled={isSpinning || isLocked}
                      onClick={() => onApplyGlobalBans(pairCandidate)}
                    >
                      {t("gacha.applyPairBanBtn", { count: pairCandidate.length })}
                    </button>
                  )}
                </div>

                {remainingBanChars.length === 0 && (
                  <p className="gacha-lock-warning" role="status">
                    {t("gacha.wheelEmptyHint")}
                  </p>
                )}

                {isLocked && (
                  <p className="gacha-lock-warning" role="status">
                    {t("gacha.banLockedHint")}
                  </p>
                )}

                {/* Active Global Bans on the Draft Board (Text-only pills) */}
                <div className="gacha-active-bans-strip">
                  <div className="gacha-active-bans-left">
                    <span className="gacha-active-bans-label">
                      {t("gacha.currentGlobalBansLabel", {
                        count:
                          banMode === "global" ? (bannedCharacters || []).length : 0,
                      })}
                    </span>
                    {banMode === "global" &&
                    Array.isArray(bannedCharacters) &&
                    bannedCharacters.length > 0 ? (
                      bannedCharacters.map((c) => (
                        <span key={c.characterName} className="gacha-ban-pill">
                          {c.characterName}
                        </span>
                      ))
                    ) : (
                      <span className="gacha-active-bans-label">
                        {t("gacha.noGlobalBansYet")}
                      </span>
                    )}
                  </div>

                  {banMode === "global" &&
                    Array.isArray(bannedCharacters) &&
                    bannedCharacters.length > 0 && (
                      <button
                        type="button"
                        className="gacha-mini-btn"
                        disabled={isSpinning || isLocked}
                        onClick={() => onApplyGlobalBans([])}
                      >
                        {t("gacha.clearGlobalBansBtn")}
                      </button>
                    )}
                </div>

                {/* Spun Results List (Pure lightweight text rows, no images or E0 points) */}
                <div className="gacha-spun-section">
                  <div className="gacha-spun-header">
                    <h5 className="gacha-spun-title">
                      {t("gacha.spunHistoryHeading", { count: spunBans.length })}
                    </h5>
                  </div>

                  {spunBans.length === 0 ? (
                    <div className="gacha-spun-empty">{t("gacha.spunEmptyHint")}</div>
                  ) : (
                    <div className="gacha-spun-list">
                      {spunBans.map((char, idx) => {
                        const isApplied = activeGlobalBanSet.has(char.characterName);
                        const isLatest = idx === spunBans.length - 1;

                        return (
                          <div
                            key={char.characterName}
                            className={`gacha-spun-row ${isLatest ? "is-latest" : ""}`}
                          >
                            <div className="gacha-spun-char">
                              <span className="gacha-spun-order">#{idx + 1}</span>
                              <span className="gacha-spun-name">
                                {char.characterName}
                              </span>
                            </div>

                            <div className="gacha-spun-actions">
                              <button
                                type="button"
                                className={`gacha-apply-one-btn ${
                                  isApplied ? "is-applied" : ""
                                }`}
                                disabled={isSpinning || isLocked}
                                onClick={() => onToggleSingleGlobalBan(char)}
                              >
                                {isApplied
                                  ? t("gacha.appliedBanBadge")
                                  : t("gacha.applySingleBanBtn")}
                              </button>

                              <button
                                type="button"
                                className="gacha-remove-spun-btn"
                                disabled={isSpinning}
                                title={t("gacha.removeSpunTitle")}
                                aria-label={t("gacha.removeSpunTitle")}
                                onClick={() => handleDiscardSpunChar(char.characterName)}
                              >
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
                                  <line x1="18" y1="6" x2="6" y2="18" />
                                  <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Collapsible Remaining Pool List (Text-only chips) */}
                <div className="gacha-pool-drawer">
                  <button
                    type="button"
                    className="gacha-mini-btn"
                    style={{ alignSelf: "flex-start" }}
                    onClick={() => setShowPoolList((v) => !v)}
                  >
                    {showPoolList
                      ? t("gacha.hidePoolToggle", { count: remainingBanChars.length })
                      : t("gacha.showPoolToggle", { count: remainingBanChars.length })}
                  </button>

                  {showPoolList && (
                    <div className="gacha-pool-chips">
                      {remainingBanChars.map((c) => (
                        <span key={c.characterName} className="gacha-pool-chip">
                          {c.characterName}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
