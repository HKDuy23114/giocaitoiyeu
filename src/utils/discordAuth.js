import { findTournamentTeam } from "./teamSheet";

const DISCORD_USER_STORAGE_KEY = "hsr_discord_user";
const DISCORD_STATE_KEY = "hsr_discord_oauth_state";
const DISCORD_RETURN_TO_KEY = "hsr_discord_return_to";

export function getDiscordClientId() {
  return (import.meta.env.VITE_DISCORD_CLIENT_ID || "").trim();
}

export function getDiscordRedirectUri() {
  if (typeof window === "undefined") return "";
  return `${window.location.origin}/auth/discord/callback`;
}

export function buildDiscordAvatarUrl(user) {
  if (!user?.id) return "";
  if (user.avatar) {
    const ext = String(user.avatar).startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=128`;
  }
  try {
    const index = Number((BigInt(user.id) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  } catch {
    return "https://cdn.discordapp.com/embed/avatars/0.png";
  }
}

export function getStoredDiscordUser() {
  try {
    const raw = localStorage.getItem(DISCORD_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.id) return null;
    if (parsed.expiresAt && Date.now() > Number(parsed.expiresAt)) {
      localStorage.removeItem(DISCORD_USER_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredDiscordUser(user) {
  try {
    localStorage.setItem(DISCORD_USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearStoredDiscordUser() {
  try {
    localStorage.removeItem(DISCORD_USER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function generateOAuthState() {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function startDiscordLogin(returnTo) {
  const clientId = getDiscordClientId();
  if (!clientId) {
    throw new Error(
      "Chưa cấu hình VITE_DISCORD_CLIENT_ID. Vui lòng thêm Discord Client ID vào biến môi trường."
    );
  }

  const state = generateOAuthState();
  const targetPath =
    returnTo ||
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/");

  try {
    sessionStorage.setItem(DISCORD_STATE_KEY, state);
    sessionStorage.setItem(DISCORD_RETURN_TO_KEY, targetPath);
  } catch {
    // Ignore storage errors
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getDiscordRedirectUri(),
    response_type: "token",
    scope: "identify",
    state,
  });

  window.location.assign(`https://discord.com/oauth2/authorize?${params.toString()}`);
}

export async function completeDiscordCallback(hashString, searchString = "") {
  const searchParams = new URLSearchParams(
    searchString.startsWith("?") ? searchString.slice(1) : searchString
  );
  const hashParams = new URLSearchParams(
    hashString.startsWith("#") ? hashString.slice(1) : hashString
  );

  const oauthError =
    hashParams.get("error") || searchParams.get("error");
  if (oauthError) {
    const desc =
      hashParams.get("error_description") ||
      searchParams.get("error_description") ||
      oauthError;
    throw new Error(`Đăng nhập Discord bị hủy hoặc lỗi: ${desc}`);
  }

  const accessToken = hashParams.get("access_token");
  const state = hashParams.get("state");
  const expiresInSec = Number(hashParams.get("expires_in") || 604800);

  if (!accessToken) {
    throw new Error("Không nhận được token xác thực từ Discord.");
  }

  let expectedState = "";
  let returnTo = "/";
  try {
    expectedState = sessionStorage.getItem(DISCORD_STATE_KEY) || "";
    returnTo = sessionStorage.getItem(DISCORD_RETURN_TO_KEY) || "/";
    sessionStorage.removeItem(DISCORD_STATE_KEY);
    sessionStorage.removeItem(DISCORD_RETURN_TO_KEY);
  } catch {
    // Ignore storage errors
  }

  if (expectedState && state !== expectedState) {
    throw new Error("Phiên xác thực Discord không hợp lệ (state mismatch). Vui lòng thử lại.");
  }

  const res = await fetch("https://discord.com/api/users/@me", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    throw new Error(`Không thể lấy thông tin tài khoản Discord (HTTP ${res.status}).`);
  }

  const profile = await res.json();
  if (!profile?.id) {
    throw new Error("Dữ liệu tài khoản Discord trả về không hợp lệ.");
  }

  const user = {
    id: String(profile.id),
    username: String(profile.username || ""),
    displayName: String(profile.global_name || profile.username || "Discord User"),
    avatarUrl: buildDiscordAvatarUrl(profile),
    expiresAt: Date.now() + expiresInSec * 1000,
  };

  saveStoredDiscordUser(user);
  return { user, returnTo };
}

/**
 * Parse comma, space, or newline separated Discord user IDs.
 */
export function parseDiscordIdList(raw) {
  if (!raw) return [];
  const tokens = String(raw)
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter((item) => /^\d{15,22}$/.test(item));
  return Array.from(new Set(tokens));
}

/**
 * Check whether a logged-in Discord user is the creator of the room.
 * Private rooms are visible in listings ONLY to their creator.
 */
export function isDiscordRoomCreator(discordUser, room) {
  if (!discordUser?.id || !room?.creatorDiscordId) return false;
  return String(room.creatorDiscordId) === String(discordUser.id);
}

function normalizeDiscordHandle(value) {
  return String(value || "")
    .trim()
    .replace(/^@+/, "")
    .replace(/#0$/, "")
    .toLowerCase();
}

function extractDiscordSnowflake(value) {
  const str = String(value || "").trim();
  const mentionMatch = str.match(/^<@!?(\d{15,22})>$/);
  if (mentionMatch) return mentionMatch[1];
  if (/^\d{15,22}$/.test(str)) return str;
  return "";
}

/**
 * Check whether a logged-in Discord user matches a team member entry (Discord username or ID).
 */
export function doesDiscordUserMatchMember(discordUser, rawMember) {
  if (!discordUser?.id || !rawMember) return false;
  const memberSnowflake = extractDiscordSnowflake(rawMember);
  if (memberSnowflake && String(discordUser.id) === memberSnowflake) {
    return true;
  }
  const userHandle = normalizeDiscordHandle(discordUser.username);
  const memberHandle = normalizeDiscordHandle(rawMember);
  if (userHandle && memberHandle && userHandle === memberHandle) {
    return true;
  }
  return false;
}

/**
 * Return "team1" | "team2" if the logged-in Discord user is a registered member
 * of either playing team in this room, or null otherwise.
 */
export function getDiscordUserPlayingTeam(discordUser, room, sheetTeams = []) {
  if (!discordUser?.id || !room) return null;

  const sheetTeam1 = findTournamentTeam(sheetTeams, room.team1Name);
  const sheetTeam2 = findTournamentTeam(sheetTeams, room.team2Name);

  const t1Members = [
    ...(Array.isArray(room.team1Members) ? room.team1Members : []),
    ...(Array.isArray(sheetTeam1?.members) ? sheetTeam1.members : []),
  ];
  if (t1Members.some((member) => doesDiscordUserMatchMember(discordUser, member))) {
    return "team1";
  }

  const t2Members = [
    ...(Array.isArray(room.team2Members) ? room.team2Members : []),
    ...(Array.isArray(sheetTeam2?.members) ? sheetTeam2.members : []),
  ];
  if (t2Members.some((member) => doesDiscordUserMatchMember(discordUser, member))) {
    return "team2";
  }

  return null;
}

/**
 * Check whether the logged-in Discord user belongs to one of the 2 playing teams.
 */
export function isDiscordUserInPlayingTeams(discordUser, room, sheetTeams = []) {
  return Boolean(getDiscordUserPlayingTeam(discordUser, room, sheetTeams));
}

/**
 * Check whether a logged-in Discord user belongs to the match
 * (member of the 2 playing teams, room creator, or previously verified participant)
 * and therefore bypasses the room password prompt.
 */
export function isDiscordUserAllowedInRoom(discordUser, room, sheetTeams = []) {
  if (!discordUser?.id || !room) return false;
  const uid = String(discordUser.id);
  if (room.creatorDiscordId && String(room.creatorDiscordId) === uid) {
    return true;
  }
  if (isDiscordUserInPlayingTeams(discordUser, room, sheetTeams)) {
    return true;
  }
  const allowed = room.allowedDiscordIds;
  if (allowed && typeof allowed === "object" && allowed[uid]) {
    return true;
  }
  return false;
}

/**
 * Parse official BTC / Tournament Host Discord IDs from VITE_OFFICIAL_HOST_IDS.
 */
export function getEnvOfficialHostIds() {
  const raw = (import.meta.env.VITE_OFFICIAL_HOST_IDS || "").trim();
  return new Set(parseDiscordIdList(raw));
}

/**
 * Check whether the logged-in Discord user is an official BTC / Tournament Host
 * authorized to publish results into the tournament history (/history).
 */
export function isOfficialHostDiscord(discordUser, officialHostsMap) {
  if (!discordUser?.id) return false;
  const uid = String(discordUser.id);
  if (getEnvOfficialHostIds().has(uid)) return true;
  if (officialHostsMap && typeof officialHostsMap === "object" && officialHostsMap[uid]) {
    return true;
  }
  return false;
}

/**
 * Determine which roles a Discord user is allowed to select when joining a room.
 * - Room creator / Official BTC Host: host, team1, team2, spectator (default: host)
 * - Member of Team 1 or Team 2 (from room members or Team sheet): their own team + spectator
 * - Custom/casual rooms (neither team is a registered Team-sheet squad): non-hosts may join
 *   team1 / team2 / spectator freely (host stays reserved for creator/BTC unless password-unlocked)
 * - Registered tournament rooms: non-members without a password are restricted to spectator only.
 */
export function getAllowedRoomRoles(
  discordUser,
  room,
  sheetTeams = [],
  officialHostsMap = null
) {
  const isCreator = isDiscordRoomCreator(discordUser, room);
  const isOfficial = isOfficialHostDiscord(discordUser, officialHostsMap);
  const isCreatorOrHost = isCreator || isOfficial;
  const playingTeam = getDiscordUserPlayingTeam(discordUser, room, sheetTeams);
  const hasPassword = Boolean((room?.passwordHash || "").trim() || (room?.password || "").trim());

  const sheetTeam1 = findTournamentTeam(sheetTeams, room?.team1Name);
  const sheetTeam2 = findTournamentTeam(sheetTeams, room?.team2Name);
  const hasRegisteredTeams = Boolean(
    (Array.isArray(room?.team1Members) && room.team1Members.length > 0) ||
      (Array.isArray(room?.team2Members) && room.team2Members.length > 0) ||
      (Array.isArray(sheetTeam1?.members) && sheetTeam1.members.length > 0) ||
      (Array.isArray(sheetTeam2?.members) && sheetTeam2.members.length > 0)
  );

  if (isCreatorOrHost) {
    return {
      allowedRoles: new Set(["host", "team1", "team2", "spectator"]),
      defaultRole: playingTeam || "host",
      isCreatorOrHost: true,
      playingTeam,
      hasRegisteredTeams,
    };
  }

  if (playingTeam === "team1") {
    return {
      allowedRoles: new Set(["team1", "spectator"]),
      defaultRole: "team1",
      isCreatorOrHost: false,
      playingTeam,
      hasRegisteredTeams,
    };
  }

  if (playingTeam === "team2") {
    return {
      allowedRoles: new Set(["team2", "spectator"]),
      defaultRole: "team2",
      isCreatorOrHost: false,
      playingTeam,
      hasRegisteredTeams,
    };
  }

  if (hasPassword) {
    return {
      allowedRoles: new Set(["host", "team1", "team2", "spectator"]),
      defaultRole: hasRegisteredTeams ? "spectator" : "team1",
      isCreatorOrHost: false,
      playingTeam: null,
      hasRegisteredTeams,
    };
  }

  if (!hasRegisteredTeams) {
    return {
      allowedRoles: new Set(["team1", "team2", "spectator"]),
      defaultRole: "team1",
      isCreatorOrHost: false,
      playingTeam: null,
      hasRegisteredTeams: false,
    };
  }

  return {
    allowedRoles: new Set(["spectator"]),
    defaultRole: "spectator",
    isCreatorOrHost: false,
    playingTeam: null,
    hasRegisteredTeams: true,
  };
}
