export const TWO_PI = Math.PI * 2;
export const WHEEL_CSS_SIZE = 420;
export const IDLE_ROTATION_RAD_PER_SEC = 0.16;
export const SOUND_PREF_KEY = "hsr_gacha_sound_v1";
export const SPIN_DURATION_PREF_KEY = "hsr_gacha_duration_v1";
export const MIN_SPIN_DURATION_SEC = 1;
export const MAX_SPIN_DURATION_SEC = 12;
export const STEP_SPIN_DURATION_SEC = 0.5;
export const DEFAULT_SPIN_DURATION_SEC = 4.5;
export const WHEEL_MULTIPLIER_STEPS = [1, 2, 3, 4];

export function clampSpinDuration(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SPIN_DURATION_SEC;
  return Math.min(MAX_SPIN_DURATION_SEC, Math.max(MIN_SPIN_DURATION_SEC, num));
}

export function readSavedSpinDuration() {
  try {
    const raw = localStorage.getItem(SPIN_DURATION_PREF_KEY);
    return raw == null ? DEFAULT_SPIN_DURATION_SEC : clampSpinDuration(raw);
  } catch {
    return DEFAULT_SPIN_DURATION_SEC;
  }
}

export function saveSpinDuration(sec) {
  try {
    localStorage.setItem(SPIN_DURATION_PREF_KEY, String(clampSpinDuration(sec)));
  } catch {
    // Ignore storage errors
  }
}

export function computeSpinMotion(durationSec, prefersReducedMotion) {
  if (prefersReducedMotion) {
    return { durationMs: 420, extraSpins: 1 };
  }
  const safeSec = clampSpinDuration(durationSec);
  return {
    durationMs: Math.round(safeSec * 1000),
    extraSpins: Math.max(2, Math.round(safeSec * 1.4)) + cryptoRandomIndex(2),
  };
}

export function nextWheelMultiplier(current) {
  const idx = WHEEL_MULTIPLIER_STEPS.indexOf(Number(current));
  if (idx < 0) return WHEEL_MULTIPLIER_STEPS[0];
  return WHEEL_MULTIPLIER_STEPS[(idx + 1) % WHEEL_MULTIPLIER_STEPS.length];
}

export function multiplySlices(items, multiplier, buildSlice) {
  const list = Array.isArray(items) ? items : [];
  const mult = Math.max(1, Number(multiplier) || 1);
  const total = list.length * mult;
  const out = [];
  for (let copy = 0; copy < mult; copy += 1) {
    for (let idx = 0; idx < list.length; idx += 1) {
      out.push(buildSlice(list[idx], copy * list.length + idx, total, copy, idx));
    }
  }
  return out;
}

export function cryptoRandomFloat() {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

export function cryptoRandomIndex(length) {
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

export function shuffleItems(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = cryptoRandomIndex(i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function getSliceIndexAtPointer(rotation, count) {
  if (count <= 0) return -1;
  const sliceArc = TWO_PI / count;
  const norm = (((-rotation) % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.min(count - 1, Math.floor(norm / sliceArc));
}

export function truncateCanvasText(ctx, text, maxWidth) {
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

/**
 * Pre-bakes static wheel slices and radial labels onto an offscreen canvas.
 */
export function bakeWheelBitmap(offscreenRef, slices) {
  if (typeof document === "undefined") return null;
  const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  const targetPx = Math.round(WHEEL_CSS_SIZE * dpr);

  let offscreen = offscreenRef.current;
  if (!offscreen) {
    offscreen = document.createElement("canvas");
    offscreenRef.current = offscreen;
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
  const count = slices.length;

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
    const slice = slices[i];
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
}

/**
 * Draws a single rotated frame from the pre-baked offscreen bitmap.
 */
export function drawWheelFrame(canvas, offscreen, slices, rotationAngle, highlightIdx) {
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
  const count = slices.length;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, WHEEL_CSS_SIZE, WHEEL_CSS_SIZE);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotationAngle);
  ctx.drawImage(offscreen, -cx, -cy, WHEEL_CSS_SIZE, WHEEL_CSS_SIZE);
  ctx.restore();

  if (count > 0 && highlightIdx >= 0 && highlightIdx < count) {
    const sliceArc = TWO_PI / count;
    const start = rotationAngle + highlightIdx * sliceArc;
    const end = start + sliceArc;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, outerRadius, start, end);
    ctx.closePath();
    ctx.fillStyle = slices[highlightIdx].activeFill;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = "rgba(243, 215, 150, 0.95)";
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, innerHubRadius, 0, TWO_PI);
  ctx.fillStyle = "#090b10";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(216, 178, 92, 0.65)";
  ctx.stroke();

  ctx.restore();
}

export function playWheelTickSound(audioCtxRef, soundEnabled) {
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
}

export function playWheelWinSound(audioCtxRef, soundEnabled) {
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
}
