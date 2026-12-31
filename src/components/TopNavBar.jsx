import { NavLink, useLocation } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";
import DiscordLoginButton from "./DiscordLoginButton";
import ThemeToggleButton from "./ThemeToggleButton";
import "../styles/topnav.css";

const HIDDEN_PREFIXES = ["/auth/discord/callback"];

export default function TopNavBar() {
  const { pathname } = useLocation();
  const { t } = useLanguage();

  if (HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }

  const navItems = [
    { to: "/", label: t("common.home"), end: true },
    { to: "/rooms", label: t("common.rooms") },
    { to: "/history", label: t("common.history") },
    { to: "/calculator", label: t("common.calculator") },
    { to: "/stats", label: t("common.stats") },
    { to: "/bracket", label: t("common.bracket") },
  ];

  const isDraftRoute = pathname.startsWith("/draft");

  return (
    <header className={`topnav-bar ${isDraftRoute ? "is-non-sticky" : ""}`}>
      <div className="topnav-inner">
        <div className="topnav-spacer" aria-hidden="true" />

        <nav className="topnav-links" aria-label={t("home.toolsNavAria")}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `topnav-link ${isActive ? "is-active" : ""}`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="topnav-auth">
          <ThemeToggleButton compact />
          <DiscordLoginButton compact />
        </div>
      </div>
    </header>
  );
}
