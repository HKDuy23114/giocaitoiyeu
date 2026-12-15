import { useEffect, useRef } from "react";

/**
 * Result popup displayed when a spin wheel lands on a slice.
 * Captures Escape and backdrop clicks so dismissing it returns cleanly to the wheel modal.
 */
export default function WheelResultPopup({ result, closeLabel, onClose }) {
  const closeBtnRef = useRef(null);

  useEffect(() => {
    if (!result) return undefined;
    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 0);

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [result, onClose]);

  if (!result) return null;

  const toneClass =
    result.sideTone === "blue"
      ? "is-blue"
      : result.sideTone === "red"
      ? "is-red"
      : result.sideTone === "boss"
      ? "is-boss"
      : "is-ban";

  return (
    <div
      className="gacha-result-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wheel-result-popup-title"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className={`gacha-result-card ${toneClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        {result.imageUrl ? (
          <div className="gacha-result-media">
            <img
              src={result.imageUrl}
              alt={result.title}
              className={`gacha-result-img ${
                result.sideTone === "boss" ? "is-boss" : ""
              }`}
            />
          </div>
        ) : (
          <div className={`gacha-result-emblem ${toneClass}`} aria-hidden="true">
            <span className="gacha-result-emblem-dot" />
          </div>
        )}

        <div className="gacha-result-body">
          <h3 id="wheel-result-popup-title" className="gacha-result-title">
            {result.title}
          </h3>
          {result.subtitle && (
            <p className="gacha-result-subtitle">{result.subtitle}</p>
          )}
        </div>

        <button
          ref={closeBtnRef}
          type="button"
          className="gacha-result-close-btn"
          onClick={onClose}
        >
          {closeLabel}
        </button>
      </div>
    </div>
  );
}
