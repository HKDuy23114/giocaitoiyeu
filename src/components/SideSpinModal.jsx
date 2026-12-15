import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../context/LanguageContext";
import {
  IDLE_ROTATION_RAD_PER_SEC,
  SOUND_PREF_KEY,
  TWO_PI,
  bakeWheelBitmap,
  computeSpinMotion,
  cryptoRandomFloat,
  cryptoRandomIndex,
  drawWheelFrame,
  getSliceIndexAtPointer,
  multiplySlices,
  nextWheelMultiplier,
  playWheelTickSound,
  playWheelWinSound,
  readSavedSpinDuration,
  saveSpinDuration,
  shuffleItems,
} from "../utils/wheelCanvas";
import "../styles/gacha.css";
import WheelDurationControl from "./WheelDurationControl";
import WheelResultPopup from "./WheelResultPopup";

const POST_LAND_HOLD_SIDE_MS = 3200;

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

/**
 * Pre-creation side selection spin wheel modal on HomePage.
 * Allows teams to spin 50/50 for Blue (1st) vs Red (2nd) before generating room links,
 * or skip directly to room creation.
 */
export default function SideSpinModal({
  initialTeam1Name,
  initialTeam2Name,
  isSubmitting = false,
  onConfirmCreate,
  onSkipCreate,
  onClose,
}) {
  const { t } = useLanguage();
  const [blueTeam, setBlueTeam] = useState(initialTeam1Name);
  const [redTeam, setRedTeam] = useState(initialTeam2Name);
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) !== "0";
    } catch {
      return true;
    }
  });

  const [sidePattern, setSidePattern] = useState(DEFAULT_SIDE_PATTERN);
  const [sideMultiplier, setSideMultiplier] = useState(1);
  const [spinDurationSec, setSpinDurationSec] = useState(() => readSavedSpinDuration());
  const [isSpinning, setIsSpinning] = useState(false);
  const [hasLanded, setHasLanded] = useState(false);
  const [landedIndex, setLandedIndex] = useState(0);
  const [sideWinnerSide, setSideWinnerSide] = useState(null); // "blue" | "red" | null
  const [sideAppliedNotice, setSideAppliedNotice] = useState("");
  const [resultPopup, setResultPopup] = useState(null);

  const canvasRef = useRef(null);
  const offscreenWheelRef = useRef(null);
  const readoutNameRef = useRef(null);
  const readoutSwatchRef = useRef(null);
  const rotationRef = useRef(0);
  const rafRef = useRef(0);
  const idleRafRef = useRef(0);
  const audioCtxRef = useRef(null);
  const lastTickSliceRef = useRef(-1);

  const sideWinnerName =
    sideWinnerSide === "blue"
      ? blueTeam
      : sideWinnerSide === "red"
      ? redTeam
      : "";

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !isSpinning && !isSubmitting && !resultPopup) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isSpinning, isSubmitting, resultPopup, onClose]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (idleRafRef.current) cancelAnimationFrame(idleRafRef.current);
    };
  }, []);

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

  const sideSlices = useMemo(
    () =>
      multiplySlices(sidePattern, sideMultiplier, (sideKey, i) => {
        const isBlue = sideKey === "team1";
        return {
          key: `side-${i}-${sideKey}`,
          label: isBlue ? blueTeam : redTeam,
          sideKey,
          fill: isBlue ? "#16357a" : "#7f142d",
          activeFill: isBlue ? "rgba(56, 189, 248, 0.22)" : "rgba(244, 63, 94, 0.22)",
        };
      }),
    [sidePattern, sideMultiplier, blueTeam, redTeam]
  );

  const bakeStaticWheel = useCallback(() => {
    return bakeWheelBitmap(offscreenWheelRef, sideSlices);
  }, [sideSlices]);

  const renderWheelFrame = useCallback(
    (rotationAngle, highlightIdx) => {
      drawWheelFrame(
        canvasRef.current,
        offscreenWheelRef.current,
        sideSlices,
        rotationAngle,
        highlightIdx
      );
    },
    [sideSlices]
  );

  const updateLiveReadoutDom = useCallback(
    (sliceIdx) => {
      const slice =
        sideSlices.length > 0 && sliceIdx >= 0
          ? sideSlices[Math.min(sliceIdx, sideSlices.length - 1)]
          : null;
      if (readoutNameRef.current) {
        readoutNameRef.current.textContent = slice?.label || blueTeam;
      }
      if (readoutSwatchRef.current) {
        const isBlue = (slice?.sideKey || "team1") === "team1";
        readoutSwatchRef.current.className = `gacha-pointer-swatch ${
          isBlue ? "is-blue" : "is-red"
        }`;
      }
    },
    [sideSlices, blueTeam]
  );

  useEffect(() => {
    if (isSpinning) return undefined;

    bakeStaticWheel();
    const count = sideSlices.length;
    const initialIdx = Math.max(0, getSliceIndexAtPointer(rotationRef.current, count));

    if (hasLanded) {
      renderWheelFrame(rotationRef.current, landedIndex);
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
      holdTimerId = window.setTimeout(() => {
        if (!cancelled) {
          idleRafRef.current = requestAnimationFrame(tickIdle);
        }
      }, POST_LAND_HOLD_SIDE_MS);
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
    sideSlices,
    isSpinning,
    hasLanded,
    landedIndex,
    bakeStaticWheel,
    renderWheelFrame,
    updateLiveReadoutDom,
  ]);

  const handleDurationChange = (nextSec) => {
    setSpinDurationSec(nextSec);
    saveSpinDuration(nextSec);
  };

  const handleMultiplySide = () => {
    if (isSpinning || isSubmitting) return;
    rotationRef.current = 0;
    setHasLanded(false);
    setLandedIndex(0);
    setResultPopup(null);
    setSideMultiplier((prev) => nextWheelMultiplier(prev));
  };

  const handleShuffleList = () => {
    if (isSpinning || isSubmitting) return;
    rotationRef.current = 0;
    setHasLanded(false);
    setLandedIndex(0);
    setResultPopup(null);
    setSidePattern((prev) => shuffleItems(prev));
  };

  const startSpin = () => {
    const count = sideSlices.length;
    if (isSpinning || isSubmitting || count === 0) return;

    if (idleRafRef.current) {
      cancelAnimationFrame(idleRafRef.current);
      idleRafRef.current = 0;
    }

    bakeStaticWheel();

    const winningIdx = cryptoRandomIndex(count);
    const targetSlice = sideSlices[winningIdx];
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

    const { durationMs, extraSpins } = computeSpinMotion(
      spinDurationSec,
      prefersReducedMotion
    );
    const totalRotationDelta = forwardDelta + extraSpins * TWO_PI;
    const targetRotation = startRotation + totalRotationDelta;

    setIsSpinning(true);
    setHasLanded(false);
    setSideAppliedNotice("");
    setResultPopup(null);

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
        playWheelTickSound(audioCtxRef, soundEnabled);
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
      playWheelWinSound(audioCtxRef, soundEnabled);

      const winnerSide = targetSlice.sideKey === "team1" ? "blue" : "red";
      setSideWinnerSide(winnerSide);
      setResultPopup({
        title: targetSlice.label,
        subtitle: t("gacha.resultPopupSideSub"),
        sideTone: winnerSide,
      });
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const handleChooseWinnerSide = (chosenSide) => {
    if (!sideWinnerSide || isSpinning || isSubmitting) return;
    const winnerLabel = sideWinnerName;
    if (chosenSide === "blue") {
      if (sideWinnerSide !== "blue") {
        setBlueTeam(redTeam);
        setRedTeam(blueTeam);
        setSideWinnerSide("blue");
      }
      setSideAppliedNotice(t("gacha.sideAppliedBlue", { team: winnerLabel }));
    } else {
      if (sideWinnerSide !== "red") {
        setBlueTeam(redTeam);
        setRedTeam(blueTeam);
        setSideWinnerSide("red");
      }
      setSideAppliedNotice(t("gacha.sideAppliedRed", { team: winnerLabel }));
    }
  };

  const handleManualSwap = () => {
    if (isSpinning || isSubmitting) return;
    setBlueTeam(redTeam);
    setRedTeam(blueTeam);
    setSideWinnerSide((prev) =>
      prev === "blue" ? "red" : prev === "red" ? "blue" : null
    );
    setSideAppliedNotice("");
  };

  const idleSlice =
    sideSlices.length > 0
      ? sideSlices[Math.min(landedIndex, sideSlices.length - 1)]
      : null;

  const initialReadoutText =
    hasLanded && sideWinnerName ? sideWinnerName : idleSlice?.label || blueTeam;
  const initialReadoutIsBlue = initialReadoutText === blueTeam;

  return (
    <div
      className="gacha-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="side-spin-modal-title"
      onClick={() => {
        if (!isSpinning && !isSubmitting) onClose();
      }}
    >
      <div className="gacha-modal-shell" onClick={(e) => e.stopPropagation()}>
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
            <h3 id="side-spin-modal-title" className="gacha-modal-title">
              {t("gacha.sideModalTitle")}
            </h3>
          </div>

          <div className="gacha-header-controls">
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
              disabled={isSpinning || isSubmitting}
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

        <div className="gacha-modal-body">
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
                disabled={isSpinning || isSubmitting || sideSlices.length === 0}
                onClick={startSpin}
              >
                {isSpinning ? t("gacha.centerSpinning") : t("gacha.centerSpin")}
              </button>
            </div>

            <div
              className={`gacha-pointer-readout ${
                hasLanded && !isSpinning ? "is-landed" : ""
              }`}
              aria-live="polite"
            >
              <div className="gacha-pointer-left">
                <span
                  ref={readoutSwatchRef}
                  className={`gacha-pointer-swatch ${
                    initialReadoutIsBlue ? "is-blue" : "is-red"
                  }`}
                  aria-hidden="true"
                />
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
              <span className="gacha-pointer-meta">50% / 50%</span>
            </div>

            <WheelDurationControl
              value={spinDurationSec}
              onChange={handleDurationChange}
              disabled={isSpinning || isSubmitting}
              label={t("gacha.durationLabel")}
            />
          </div>

          <div className="gacha-control-pane">
            <div className="gacha-section-head">
              <h4 className="gacha-section-title">{t("gacha.sideHeading")}</h4>
              <p className="gacha-section-desc">{t("gacha.sidePreCreateDesc")}</p>
            </div>

            <div className="gacha-sides-overview">
              <div className="gacha-side-slot is-blue">
                <span className="gacha-side-role">{t("gacha.blueSideLabel")}</span>
                <span className="gacha-side-team" title={blueTeam}>
                  {blueTeam}
                </span>
              </div>
              <div className="gacha-side-slot is-red">
                <span className="gacha-side-role">{t("gacha.redSideLabel")}</span>
                <span className="gacha-side-team" title={redTeam}>
                  {redTeam}
                </span>
              </div>
            </div>

            <div className="gacha-primary-row">
              <button
                type="button"
                className="gacha-spin-cta"
                disabled={isSpinning || isSubmitting}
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
                disabled={isSpinning || isSubmitting}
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
                disabled={isSpinning || isSubmitting}
                onClick={handleManualSwap}
              >
                {t("gacha.manualSwapBtn")}
              </button>

              <button
                type="button"
                className={`gacha-secondary-btn ${
                  sideMultiplier > 1 ? "is-multiplied" : ""
                }`}
                disabled={isSpinning || isSubmitting}
                title={t("gacha.multiplySlicesTitle")}
                onClick={handleMultiplySide}
              >
                {t("gacha.multiplySlicesBtn", { mult: sideMultiplier })}
              </button>
            </div>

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
                    disabled={isSubmitting}
                    onClick={() => handleChooseWinnerSide("blue")}
                  >
                    {t("gacha.pickBlueBtn", { team: sideWinnerName })}
                  </button>
                  <button
                    type="button"
                    className="gacha-pick-side-btn pick-red"
                    disabled={isSubmitting}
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

            <div className="gacha-create-actions">
              <button
                type="button"
                className="gacha-confirm-create-btn"
                disabled={isSpinning || isSubmitting}
                onClick={() => onConfirmCreate(blueTeam, redTeam)}
              >
                {isSubmitting
                  ? t("gacha.creatingRoomBtn")
                  : t("gacha.confirmCreateRoomBtn")}
              </button>
              <button
                type="button"
                className="gacha-skip-create-btn"
                disabled={isSpinning || isSubmitting}
                onClick={onSkipCreate}
              >
                {t("gacha.skipSpinCreateBtn")}
              </button>
            </div>
          </div>
        </div>
      </div>

      <WheelResultPopup
        result={resultPopup}
        closeLabel={t("common.close")}
        onClose={() => setResultPopup(null)}
      />
    </div>
  );
}
