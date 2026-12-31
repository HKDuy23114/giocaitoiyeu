import React, { useState } from "react";
import { parseSignedDecimal } from "../utils/numberInput";

const SIGNED_DECIMAL_PARTIAL_RE = /^-?\d*(?:[.,]\d*)?$/;
const SIGNED_DECIMAL_COMPLETE_RE = /^-?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;

/**
 * Text-based decimal input that allows typing negative numbers and both '.' and ','
 * decimal separators (e.g. "-0.6", "-0,6") without fighting intermediate states.
 */
export default function SignedDecimalInput({
  value = 0,
  onChangeValue,
  step = 1,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}) {
  const [isFocused, setIsFocused] = useState(false);
  const [draftText, setDraftText] = useState("");

  const numericValue = parseSignedDecimal(value, 0);
  const displayValue = isFocused ? draftText : String(numericValue);

  const handleFocus = (e) => {
    setIsFocused(true);
    setDraftText(String(numericValue));
    onFocus?.(e);
  };

  const handleChange = (e) => {
    let nextRaw = e.target.value.replace(/\s+/g, "");

    // Allow pressing '-' when the field currently holds only '0'
    if (draftText === "0" && nextRaw === "0-") {
      nextRaw = "-";
    }

    if (!SIGNED_DECIMAL_PARTIAL_RE.test(nextRaw)) {
      return;
    }

    setDraftText(nextRaw);

    if (nextRaw === "") {
      onChangeValue?.(0);
      return;
    }

    if (SIGNED_DECIMAL_COMPLETE_RE.test(nextRaw)) {
      onChangeValue?.(parseSignedDecimal(nextRaw, 0));
    }
  };

  const handleBlur = (e) => {
    setIsFocused(false);
    const committed = parseSignedDecimal(draftText, 0);
    setDraftText(String(committed));
    onChangeValue?.(committed);
    onBlur?.(e);
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const delta = e.key === "ArrowUp" ? step : -step;
      const current = parseSignedDecimal(isFocused ? draftText : numericValue, 0);
      const next = Number((current + delta).toFixed(4));
      const clean = next === 0 ? 0 : next;
      setDraftText(String(clean));
      onChangeValue?.(clean);
    }
    onKeyDown?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={displayValue}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
  );
}
