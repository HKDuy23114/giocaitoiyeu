import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../context/LanguageContext";

function measureSpotlightRect() {
  const mediaEl = document.querySelector(".staged-spotlight-media");
  if (mediaEl) {
    const r = mediaEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    }
  }
  const panelEl = document.querySelector(".staged-spotlight-panel");
  if (panelEl) {
    const r = panelEl.getBoundingClientRect();
    if (r.width > 0) {
      const w = Math.max(180, r.width - 24);
      const h = Math.round((w * 4) / 3);
      return { left: r.left + 12, top: r.top + 54, width: w, height: h };
    }
  }
  return null;
}

/**
 * Animates a newly locked character shrinking and flying from the right-side
 * spotlight preview into its target draft slot.
 */
export default function PickRevealOverlay({
  stagedChar,
  draft,
  banSlotsSet,
  draftOrder,
  team1Name,
  team2Name,
  resolveAssetUrl,
  isHydrated = true,
}) {
  const { t } = useLanguage();
  const [animState, setAnimState] = useState(null);
  const cardRef = useRef(null);
  const prevDraftLenRef = useRef(isHydrated ? draft.length : null);
  const lastSpotlightRectRef = useRef(null);

  useEffect(() => {
    if (stagedChar) {
      const rect = measureSpotlightRect();
      if (rect) lastSpotlightRectRef.current = rect;
    }
  }, [stagedChar]);

  useEffect(() => {
    if (!isHydrated) {
      prevDraftLenRef.current = draft.length;
      return;
    }

    if (prevDraftLenRef.current === null) {
      prevDraftLenRef.current = draft.length;
    }

    const prevLen = prevDraftLenRef.current;
    const currLen = draft.length;
    prevDraftLenRef.current = currLen;

    if (currLen === prevLen + 1) {
      const targetIndex = currLen - 1;
      const lockedChar = draft[targetIndex];
      const lockedTeam = draftOrder[targetIndex];
      const lockedIsBan = banSlotsSet.has(targetIndex);
      const originRect = measureSpotlightRect() || lastSpotlightRectRef.current;
      lastSpotlightRectRef.current = null;

      if (lockedChar) {
        setAnimState({
          char: lockedChar,
          team: lockedTeam,
          isBan: lockedIsBan,
          phase: "pre-fly",
          targetIndex,
          originRect,
          flyTransform: null,
        });
      }
    }
  }, [draft, draftOrder, banSlotsSet, isHydrated]);

  useEffect(() => {
    if (!animState) return;

    if (animState.phase === "pre-fly") {
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        const cardEl = cardRef.current;
        const slotEl =
          animState.targetIndex !== null
            ? document.querySelector(`[data-slot-index="${animState.targetIndex}"]`)
            : null;

        const originRect = animState.originRect;
        let flyTransform = originRect
          ? "translate3d(0, 0, 0) scale(0.32)"
          : "translate(-50%, -50%) scale(0.32)";

        if (slotEl && (originRect || cardEl)) {
          const startRect = originRect || cardEl.getBoundingClientRect();
          const slotRect = slotEl.getBoundingClientRect();
          if (startRect.width > 0 && slotRect.width > 0) {
            const cx = startRect.left + startRect.width / 2;
            const cy = startRect.top + startRect.height / 2;
            const tx = slotRect.left + slotRect.width / 2;
            const ty = slotRect.top + slotRect.height / 2;
            const dx = tx - cx;
            const dy = ty - cy;
            const sx = Math.max(0.18, slotRect.width / startRect.width);
            const sy = Math.max(0.18, slotRect.height / startRect.height);
            flyTransform = originRect
              ? `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`
              : `translate3d(calc(-50% + ${dx}px), calc(-50% + ${dy}px), 0) scale(${sx}, ${sy})`;
          }
        }

        raf2 = requestAnimationFrame(() => {
          setAnimState((prev) =>
            prev && prev.phase === "pre-fly"
              ? { ...prev, phase: "flying", flyTransform }
              : prev
          );
        });
      });

      return () => {
        cancelAnimationFrame(raf1);
        if (raf2) cancelAnimationFrame(raf2);
      };
    }

    if (animState.phase === "flying") {
      const timer = setTimeout(() => {
        setAnimState(null);
      }, 480);
      return () => clearTimeout(timer);
    }
  }, [animState]);

  if (!animState || !animState.char) return null;

  const { char, team, isBan, phase, originRect, flyTransform } = animState;
  const teamLabel = team === "team2" ? team2Name : team1Name;
  const imgSrc = resolveAssetUrl(char.imageFull || char.imageIcon);

  const inlineStyle = {};
  if (originRect) {
    inlineStyle.left = `${originRect.left}px`;
    inlineStyle.top = `${originRect.top}px`;
    inlineStyle.width = `${originRect.width}px`;
    inlineStyle.height = `${originRect.height}px`;
    inlineStyle.transform =
      phase === "flying" && flyTransform ? flyTransform : "translate3d(0, 0, 0) scale(1)";
  } else if (phase === "flying" && flyTransform) {
    inlineStyle.transform = flyTransform;
  }

  return (
    <div
      ref={cardRef}
      className={`pick-reveal-card ${team === "team2" ? "is-team2" : "is-team1"} ${
        isBan ? "is-ban" : "is-pick"
      } phase-${phase}`}
      style={inlineStyle}
      aria-hidden="true"
    >
      <div className="pick-reveal-media">
        <img src={imgSrc} alt={char.characterName} />
        <div className="pick-reveal-vignette" />
      </div>
      <div className="pick-reveal-meta">
        <span className="pick-reveal-badge">
          {teamLabel} · {isBan ? t("draft.revealBan") : t("draft.revealPick")}
        </span>
        <strong className="pick-reveal-name">{char.characterName}</strong>
      </div>
    </div>
  );
}
