import { useEffect, useId, useMemo, useState } from "react";
import { ref, set } from "firebase/database";
import { db } from "../firebase";
import { Link } from "react-router-dom";
import DiscordLoginButton from "../components/DiscordLoginButton";
import ThemeToggleButton from "../components/ThemeToggleButton";
import { useDiscordAuth } from "../context/useDiscordAuth";
import {
  generateRoleToken,
  hashRoleToken,
  hashRoomPassword,
  saveRoomSessionAuth,
} from "../utils/roomPassword";
import {
  fetchTournamentTeams,
  getCachedTournamentTeams,
} from "../utils/teamSheet";
import "../styles/home.css";

function TeamNameField({
  id,
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  teams,
  teamsLoading,
  otherTeamName,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listboxId = useId();

  const filteredTeams = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (team) =>
        team.name.toLowerCase().includes(q) ||
        team.members.some((m) => m.toLowerCase().includes(q))
    );
  }, [teams, value]);

  const showDropdown =
    isOpen && (filteredTeams.length > 0 || (teamsLoading && !value.trim()));

  const selectTeam = (teamName) => {
    onChange(teamName);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      if (!isOpen) setIsOpen(true);
      if (filteredTeams.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % filteredTeams.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      if (isOpen && filteredTeams.length > 0) {
        e.preventDefault();
        setActiveIndex((prev) =>
          prev <= 0 ? filteredTeams.length - 1 : prev - 1
        );
      }
      return;
    }

    if (e.key === "Escape") {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (e.key === "Enter") {
      if (isOpen && activeIndex >= 0 && filteredTeams[activeIndex]) {
        e.preventDefault();
        selectTeam(filteredTeams[activeIndex].name);
        return;
      }
      onSubmit();
    }
  };

  const normalizedOther = otherTeamName.trim().toLowerCase();

  return (
    <div className="home-field">
      <label htmlFor={id}>{label}</label>
      <div className="home-combobox">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-activedescendant={
            showDropdown && activeIndex >= 0
              ? `${listboxId}-opt-${activeIndex}`
              : undefined
          }
          autoComplete="off"
          className="home-input"
          placeholder={placeholder}
          value={value}
          onFocus={() => {
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onBlur={() => {
            setIsOpen(false);
            setActiveIndex(-1);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
        />

        {showDropdown && (
          <ul
            id={listboxId}
            role="listbox"
            className="home-team-dropdown"
            aria-label={`Danh sách ${label}`}
          >
            {teamsLoading && filteredTeams.length === 0 ? (
              <li className="home-team-option-status">
                Đang tải danh sách đội từ Sheet...
              </li>
            ) : (
              filteredTeams.map((team, index) => {
                const isSelected =
                  value.trim().toLowerCase() === team.name.toLowerCase();
                const isOtherTeam =
                  normalizedOther &&
                  normalizedOther === team.name.toLowerCase();
                const isActive = index === activeIndex;

                return (
                  <li
                    key={team.name}
                    id={`${listboxId}-opt-${index}`}
                    role="option"
                    aria-selected={isSelected}
                    className={`home-team-option ${isActive ? "is-active" : ""} ${
                      isSelected ? "is-selected" : ""
                    }`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectTeam(team.name);
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    <div className="home-team-option-main">
                      <span className="home-team-option-name">{team.name}</span>
                      {isOtherTeam && (
                        <span className="home-team-option-tag">
                          Đã chọn bên kia
                        </span>
                      )}
                    </div>
                    {team.members.length > 0 && (
                      <span className="home-team-option-members">
                        {team.members.join(" · ")}
                      </span>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function HomePage() {
  const [links, setLinks] = useState(null);
  const [team1Name, setTeam1Name] = useState("");
  const [team2Name, setTeam2Name] = useState("");
  const [sheetTeams, setSheetTeams] = useState(() => getCachedTournamentTeams());
  const [teamsLoading, setTeamsLoading] = useState(
    () => getCachedTournamentTeams().length === 0
  );
  const { user: discordUser } = useDiscordAuth();
  const [usePassword, setUsePassword] = useState(false);
  const [isPrivate, setIsPrivate] = useState(true);
  const [createError, setCreateError] = useState("");
  const [roomPassword, setRoomPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [copiedRole, setCopiedRole] = useState("");

  useEffect(() => {
    document.title = "HSR Draft Tool — Giỏ Cải Tôi Yêu";
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchTournamentTeams(controller.signal)
      .then((list) => {
        setSheetTeams(list);
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.warn("Không tải được danh sách đội từ Google Sheet:", err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setTeamsLoading(false);
        }
      });
    return () => controller.abort();
  }, []);

  const createRoom = async () => {
    setCreateError("");
    if (!discordUser?.id) {
      setCreateError("Vui lòng đăng nhập Discord trước khi tạo phòng.");
      return;
    }
    const cleanT1 = team1Name.trim() || "Đội 1";
    const cleanT2 = team2Name.trim() || "Đội 2";
    const cleanPass = usePassword ? roomPassword.trim() : "";

    const roomID =
      Date.now().toString(36) + Math.random().toString(36).substring(2, 8);

    const hostToken = generateRoleToken();
    const team1Token = generateRoleToken();
    const team2Token = generateRoleToken();

    const [hostTokenHash, team1TokenHash, team2TokenHash] = await Promise.all([
      hashRoleToken(roomID, "host", hostToken),
      hashRoleToken(roomID, "team1", team1Token),
      hashRoleToken(roomID, "team2", team2Token),
    ]);

    const baseQuery = `room=${roomID}&team1=${encodeURIComponent(
      cleanT1
    )}&team2=${encodeURIComponent(cleanT2)}`;

    const hostLink = `${window.location.origin}/draft?${baseQuery}&token=${hostToken}`;
    const team1Link = `${window.location.origin}/draft?${baseQuery}&token=${team1Token}`;
    const team2Link = `${window.location.origin}/draft?${baseQuery}&token=${team2Token}`;
    const streamLink = `${window.location.origin}/draft?${baseQuery}`;

    const allowedDiscordIds = {};
    if (discordUser?.id) {
      allowedDiscordIds[discordUser.id] = {
        id: discordUser.id,
        displayName: discordUser.displayName,
        username: discordUser.username,
        avatarUrl: discordUser.avatarUrl,
        role: "host",
        addedAt: Date.now(),
      };
    }

    const roomPayload = {
      draft: [],
      team1Name: cleanT1,
      team2Name: cleanT2,
      createdAt: Date.now(),
      isPrivate: Boolean(isPrivate),
      creatorName:
        discordUser?.displayName || discordUser?.username || "Discord User",
      roleTokenHashes: {
        host: hostTokenHash,
        team1: team1TokenHash,
        team2: team2TokenHash,
      },
    };
    if (discordUser?.id) {
      roomPayload.creatorDiscordId = discordUser.id;
      roomPayload.creatorDisplayName =
        discordUser.displayName || discordUser.username || "Discord User";
      roomPayload.creatorUsername = discordUser.username || "";
      roomPayload.creatorAvatarUrl = discordUser.avatarUrl || "";
    }
    if (Object.keys(allowedDiscordIds).length > 0) {
      roomPayload.allowedDiscordIds = allowedDiscordIds;
    }
    if (cleanPass) {
      const passHash = await hashRoomPassword(roomID, cleanPass);
      roomPayload.passwordHash = passHash;
      saveRoomSessionAuth(roomID, passHash);
    }

    set(ref(db, "rooms/" + roomID), roomPayload);

    setLinks({
      roomID,
      team1Name: cleanT1,
      team2Name: cleanT2,
      hasPassword: Boolean(cleanPass),
      isPrivate: Boolean(isPrivate),
      creatorName:
        discordUser?.displayName || discordUser?.username || "Discord User",
      host: hostLink,
      team1: team1Link,
      team2: team2Link,
      stream: streamLink,
    });
  };

  const copyText = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedRole(key);
    setTimeout(() => {
      setCopiedRole("");
    }, 1800);
  };

  const copyAllLinksBundle = () => {
    if (!links) return;
    const bundle = [
      `[Giỏ Cải Tôi Yêu] Phòng Draft: ${links.team1Name} vs ${links.team2Name}`,
      `- Trọng tài (Host): ${links.host}`,
      `- ${links.team1Name}: ${links.team1}`,
      `- ${links.team2Name}: ${links.team2}`,
      `- Khán giả / OBS Stream: ${links.stream}`,
    ].join("\n");
    copyText(bundle, "all");
  };

  return (
    <div className="home-page">
      <div className="home-shell">
        <header className="home-hero-header">
          <div className="home-title-row">
            <h1 className="home-title">Giỏ Cải Tôi Yêu</h1>
            <span className="home-edition-badge">Honkai: Star Rail Draft</span>
            <div className="home-discord-slot" style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <ThemeToggleButton compact />
              <DiscordLoginButton showId />


            </div>
          </div>
          <p className="home-subtitle">
            Hệ thống Ban/Pick thời gian thực, đồng hồ thi đấu và tính điểm cân bằng{" "}
            <strong>Cost / Cycle</strong> dành riêng cho cộng đồng giải đấu{" "}
            <strong>Giỏ Cải Tôi Yêu</strong>.
          </p>
        </header>

        <main className="home-grid">
          {/* LEFT: TOURNAMENT ROOM MANAGEMENT */}
          <section className="home-left-col" aria-labelledby="room-col-heading">
            <h2 id="room-col-heading" className="home-tools-heading">
              Tạo Phòng
            </h2>
            <div className="home-room-panel" aria-labelledby="room-panel-title">
            <div>
              <h2 id="room-panel-title" className="home-panel-heading">
                Phòng Thi Đấu Chính Thức
              </h2>
              <p className="home-panel-desc">
                Dành cho Trọng tài khởi tạo phòng trực tuyến, xuất đường dẫn riêng cho 2 đội
                tuyển và màn hình chiếu Livestream.
              </p>
            </div>

            {!links && (
              <div className="home-form-stack">
                <div className="home-team-inputs">
                  <TeamNameField
                    id="team1-input"
                    label="Tên Đội 1 (Xanh)"
                    placeholder="Ví dụ: Giỏ Cải Xanh"
                    value={team1Name}
                    onChange={setTeam1Name}
                    onSubmit={createRoom}
                    teams={sheetTeams}
                    teamsLoading={teamsLoading}
                    otherTeamName={team2Name}
                  />

                  <TeamNameField
                    id="team2-input"
                    label="Tên Đội 2 (Đỏ)"
                    placeholder="Ví dụ: Giỏ Cải Đỏ"
                    value={team2Name}
                    onChange={setTeam2Name}
                    onSubmit={createRoom}
                    teams={sheetTeams}
                    teamsLoading={teamsLoading}
                    otherTeamName={team1Name}
                  />
                </div>

                <div className="home-field">
                  <div className="home-switch-row">
                    <span className="home-switch-label">Đặt mật khẩu phòng</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={usePassword}
                      className={`home-switch-btn ${usePassword ? "is-on" : ""}`}
                      onClick={() => {
                        setUsePassword((prev) => {
                          if (prev) {
                            setRoomPassword("");
                            setShowPassword(false);
                          }
                          return !prev;
                        });
                      }}
                    >
                      <span className="home-switch-track" aria-hidden="true">
                        <span className="home-switch-thumb" />
                      </span>
                      <span className="home-switch-text">
                        {usePassword ? "ON" : "OFF"}
                      </span>
                    </button>
                  </div>

                  {usePassword && (
                    <div className="home-password-wrap">
                      <input
                        id="room-password-input"
                        type={showPassword ? "text" : "password"}
                        className="home-input"
                        placeholder="Nhập mật khẩu cho phòng..."
                        value={roomPassword}
                        onChange={(e) => setRoomPassword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") createRoom();
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="home-password-toggle"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      >
                        {showPassword ? "Ẩn" : "Hiện"}
                      </button>
                    </div>
                  )}

                  <div className="home-switch-row" style={{ marginTop: "6px" }}>
                    <span className="home-switch-label">
                      Công khai phòng ({isPrivate ? "Đang là Private" : "Đang là Public"})
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!isPrivate}
                      className={`home-switch-btn ${!isPrivate ? "is-on" : ""}`}
                      onClick={() => {
                        setCreateError("");
                        setIsPrivate((prev) => !prev);
                      }}
                    >
                      <span className="home-switch-track" aria-hidden="true">
                        <span className="home-switch-thumb" />
                      </span>
                      <span className="home-switch-text">
                        {!isPrivate ? "ON · Public" : "OFF · Private"}
                      </span>
                    </button>
                  </div>

                  {!discordUser?.id && (
                    <div
                      className="home-feedback error"
                      role="alert"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "10px",
                        flexWrap: "wrap",
                      }}
                    >
                      <span>Bắt buộc đăng nhập Discord để tạo phòng mới.</span>
                      <DiscordLoginButton compact />
                    </div>
                  )}

                  {createError && (
                    <div className="home-feedback error" role="alert">
                      {createError}
                    </div>
                  )}
                </div>

                <div className="home-btn-row">
                  <button
                    type="button"
                    className="home-primary-btn"
                    disabled={!discordUser?.id}
                    onClick={createRoom}
                  >
                    Tạo phòng & Xuất đường dẫn
                  </button>
                  <Link to="/rooms" className="home-secondary-btn">
                    Xem phòng đang có
                  </Link>
                </div>
              </div>
            )}

            {links && (
              <div className="home-form-stack">
                <div className="home-feedback info" role="status">
                  Đã khởi tạo phòng <strong>#{links.roomID.slice(-6)}</strong> cho cặp đấu{" "}
                  <strong>{links.team1Name}</strong> vs <strong>{links.team2Name}</strong>
                  {links.isPrivate ? " · Riêng tư (Private)" : " · Công khai (Public)"}
                  {links.hasPassword ? " · Có mật khẩu" : ""}
                  {links.creatorName ? ` · Người tạo: ${links.creatorName}` : ""}.
                </div>

                <div className="home-links-list">
                  {[
                    { key: "host", title: "Trọng tài (Host)", url: links.host },
                    { key: "team1", title: links.team1Name, url: links.team1 },
                    { key: "team2", title: links.team2Name, url: links.team2 },
                    { key: "stream", title: "OBS / Khán giả", url: links.stream },
                  ].map((item) => (
                    <div key={item.key} className="home-link-item">
                      <div className="home-link-role">{item.title}</div>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="home-link-url"
                        title={item.url}
                      >
                        {item.url}
                      </a>
                      <button
                        type="button"
                        className="home-copy-btn"
                        onClick={() => copyText(item.url, item.key)}
                      >
                        {copiedRole === item.key ? "Đã chép!" : "Sao chép"}
                      </button>
                    </div>
                  ))}
                </div>

                <div className="home-btn-row">
                  <button
                    type="button"
                    className="home-secondary-btn"
                    onClick={() => {
                      setLinks(null);
                      setTeam1Name("");
                      setTeam2Name("");
                      setUsePassword(false);
                      setRoomPassword("");
                      setShowPassword(false);
                    }}
                  >
                    Tạo phòng khác
                  </button>
                  <button
                    type="button"
                    className="home-secondary-btn"
                    onClick={copyAllLinksBundle}
                  >
                    {copiedRole === "all" ? "Đã chép trọn bộ!" : "Chép cả 4 link"}
                  </button>
                  <a
                    href={links.host}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="home-primary-btn"
                    style={{ textDecoration: "none" }}
                  >
                    Vào phòng vai trò Host
                  </a>
                </div>
              </div>
            )}
            </div>
          </section>

          {/* RIGHT: PUBLIC COMMUNITY TOOLS */}
          <nav className="home-tools-col" aria-label="Công cụ mở cho cộng đồng">
            <h2 className="home-tools-heading">Phòng Đấu & Công Cụ Cộng Đồng</h2>

            <Link to="/rooms" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">Phòng Đang Hoạt Động</span>
                <span className="home-tool-desc">
                  Xem danh sách các phòng Draft đang mở theo thời gian thực và tham gia theo vai
                  trò.
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/history" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">Lịch Sử Đấu</span>
                <span className="home-tool-desc">
                  Tra cứu kết quả các trận đã chốt, đội hình Ban/Pick, bậc E/S và điểm Cost —
                  Cycle chi tiết.
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/calculator" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">Máy Tính Cost Đội Hình</span>
                <span className="home-tool-desc">
                  Ráp nhanh đội hình 4 nhân vật (E0–E6), gắn Nón Ánh Sáng (S1–S5) và tính tổng
                  điểm quy đổi theo số Cycle.
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>

            <Link to="/data" className="home-tool-link">
              <div className="home-tool-body">
                <span className="home-tool-name">Bảng Điểm Cân Bằng</span>
                <span className="home-tool-desc">
                  Tra cứu, lọc và sắp xếp bảng điểm Cost E0–E6 & Light Cone S1–S5 đồng bộ trực
                  tiếp từ Google Sheets của giải.
                </span>
              </div>
              <span className="home-tool-arrow" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </span>
            </Link>
          </nav>
        </main>
      </div>

      <footer className="home-footer">
        <span>Giải đấu cộng đồng Honkai: Star Rail — Giỏ Cải Tôi Yêu</span>
        <span>Dữ liệu điểm cân bằng đồng bộ trực tuyến từ Ban Tổ Chức</span>
      </footer>
    </div>
  );
}
