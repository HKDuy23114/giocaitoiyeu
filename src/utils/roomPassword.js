// Pure-JS SHA-256 fallback for non-HTTPS LAN contexts where crypto.subtle is unavailable
function sha256Fallback(message) {
  const utf8 = unescape(encodeURIComponent(message));
  const bytes = new Array(utf8.length);
  for (let i = 0; i < utf8.length; i += 1) {
    bytes[i] = utf8.charCodeAt(i);
  }

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i -= 1) {
    bytes.push((bitLen / Math.pow(2, i * 8)) & 0xff);
  }

  const rotr = (n, x) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < bytes.length; offset += 64) {
    const W = new Array(64);
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      W[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }

  return H.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
}

async function sha256Hex(input) {
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const buffer = await window.crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return sha256Fallback(input);
}

/**
 * Hash room password with roomID as salt using SHA-256.
 */
export async function hashRoomPassword(roomID, plainPassword) {
  return sha256Hex(`${roomID}:${plainPassword}`);
}

const TOKEN_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/**
 * Generate a URL-safe random secret token for a room role link.
 */
export function generateRoleToken(length = 16) {
  const chars = new Array(length);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(length);
    window.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      chars[i] = TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
    }
    return chars.join("");
  }
  for (let i = 0; i < length; i += 1) {
    chars[i] =
      TOKEN_ALPHABET[Math.floor(Math.random() * TOKEN_ALPHABET.length)];
  }
  return chars.join("");
}

/**
 * Hash a role token with roomID and role so raw tokens are never stored in Firebase.
 */
export async function hashRoleToken(roomID, role, token) {
  return sha256Hex(`${roomID}:${role}:${token}`);
}

/**
 * Resolve a verified role ("host" | "team1" | "team2" | "spectator") from a URL token.
 */
export async function resolveRoleFromToken(roomID, token, roleTokenHashes) {
  const cleanToken = (token || "").trim();
  if (!cleanToken || !roleTokenHashes) return "spectator";

  for (const roleKey of ["host", "team1", "team2"]) {
    const expected = roleTokenHashes[roleKey];
    if (!expected) continue;
    const computed = await hashRoleToken(roomID, roleKey, cleanToken);
    if (computed === expected) {
      if (roleTokenHashes.sidesSwapped) {
        if (roleKey === "team1") return "team2";
        if (roleKey === "team2") return "team1";
      }
      return roleKey;
    }
  }
  return "spectator";
}

/**
 * Extract raw token whether the user pastes just the token or a full draft URL.
 */
export function extractRoleToken(input) {
  const raw = (input || "").trim();
  if (!raw) return "";
  try {
    if (raw.includes("token=")) {
      const url = raw.startsWith("http")
        ? new URL(raw)
        : new URL(raw, "https://placeholder.local");
      const fromQuery = url.searchParams.get("token");
      if (fromQuery) return fromQuery.trim();
    }
  } catch {
    // Fall back to raw string
  }
  return raw;
}

function getRoomSessionAuthKey(roomID, discordUserId = "") {
  const uid = String(discordUserId || "").trim();
  return uid ? `room_auth_${roomID}_${uid}` : `room_auth_${roomID}`;
}

export function isRoomSessionAuthorized(roomID, expectedSecret, discordUserId = "") {
  if (!expectedSecret) return true;
  try {
    return (
      sessionStorage.getItem(getRoomSessionAuthKey(roomID, discordUserId)) ===
      expectedSecret
    );
  } catch {
    return false;
  }
}

export function saveRoomSessionAuth(roomID, secret, discordUserId = "") {
  if (!roomID || !secret) return;
  try {
    sessionStorage.setItem(getRoomSessionAuthKey(roomID, discordUserId), secret);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Encode a role ("host" | "team1" | "team2") into an opaque room-bound URL parameter.
 * Prevents users from editing "role=team1" to "role=team2" in the address bar.
 */
export async function encodeRoleParam(roomID, role) {
  if (!roomID || (role !== "host" && role !== "team1" && role !== "team2")) {
    return "";
  }
  const digest = await sha256Hex(`gcty-role-v1:${roomID}:${role}`);
  return digest.slice(0, 16);
}

/**
 * Decode and verify an opaque "&r=" role parameter for a given roomID.
 * Returns "host" | "team1" | "team2" | "spectator".
 */
export async function decodeRoleParam(roomID, code) {
  const cleanCode = (code || "").trim().toLowerCase();
  if (!roomID || !cleanCode) return "spectator";
  for (const roleKey of ["host", "team1", "team2"]) {
    const expected = await encodeRoleParam(roomID, roleKey);
    if (cleanCode === expected) {
      return roleKey;
    }
  }
  return "spectator";
}

const CREATED_LINKS_KEY = "hsr_created_room_links_v1";

/**
 * Persist generated token links in localStorage so the room creator can still
 * copy them later from /rooms after navigating away from Home.
 */
export function saveCreatedRoomLinks(roomID, links) {
  if (!roomID || !links) return;
  try {
    const raw = localStorage.getItem(CREATED_LINKS_KEY);
    const map = raw ? JSON.parse(raw) : {};
    const next = {
      ...(map && typeof map === "object" ? map : {}),
      [roomID]: {
        host: links.host || "",
        team1: links.team1 || "",
        team2: links.team2 || "",
        stream: links.stream || "",
        savedAt: Date.now(),
      },
    };
    const entries = Object.entries(next)
      .sort((a, b) => Number(b[1]?.savedAt || 0) - Number(a[1]?.savedAt || 0))
      .slice(0, 30);
    localStorage.setItem(CREATED_LINKS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedCreatedRoomLinks(roomID) {
  if (!roomID) return null;
  try {
    const raw = localStorage.getItem(CREATED_LINKS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw);
    const entry = map?.[roomID];
    if (entry && (entry.host || entry.team1 || entry.team2 || entry.stream)) {
      return entry;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}
