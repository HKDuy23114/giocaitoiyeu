import { useId } from "react";
import {
  MAX_SPIN_DURATION_SEC,
  MIN_SPIN_DURATION_SEC,
  STEP_SPIN_DURATION_SEC,
} from "../utils/wheelCanvas";

export default function WheelDurationControl({
  value,
  onChange,
  disabled = false,
  label,
}) {
  const inputId = useId();

  return (
    <div className="gacha-duration-row">
      <div className="gacha-duration-head">
        <label htmlFor={inputId} className="gacha-duration-label">
          {label}
        </label>
        <span className="gacha-duration-value">{Number(value).toFixed(1)}s</span>
      </div>
      <input
        id={inputId}
        type="range"
        className="gacha-duration-slider"
        min={MIN_SPIN_DURATION_SEC}
        max={MAX_SPIN_DURATION_SEC}
        step={STEP_SPIN_DURATION_SEC}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
