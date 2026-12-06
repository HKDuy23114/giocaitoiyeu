import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDiscordAuth } from "../context/useDiscordAuth";
import { useLanguage } from "../context/LanguageContext";
import { completeDiscordCallback } from "../utils/discordAuth";

// Deduplicate callback execution across React StrictMode double-mounts in dev
let pendingCallbackKey = "";
let pendingCallbackPromise = null;

function runCallbackOnce(hash, search) {
  const key = `${hash}|${search}`;
  if (pendingCallbackPromise && pendingCallbackKey === key) {
    return pendingCallbackPromise;
  }
  pendingCallbackKey = key;
  pendingCallbackPromise = completeDiscordCallback(hash, search);
  return pendingCallbackPromise;
}

export default function DiscordCallbackPage() {
  const navigate = useNavigate();
  const { setUser } = useDiscordAuth();
  const { t } = useLanguage();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const hash = window.location.hash;
    const search = window.location.search;

    runCallbackOnce(hash, search)
      .then(({ user, returnTo }) => {
        if (window.location.hash) {
          window.history.replaceState(null, "", window.location.pathname);
        }
        if (!active) return;
        setUser(user);
        const safeTarget = returnTo && returnTo.startsWith("/") ? returnTo : "/";
        navigate(safeTarget, { replace: true });
      })
      .catch((err) => {
        if (window.location.hash) {
          window.history.replaceState(null, "", window.location.pathname);
        }
        if (!active) return;
        setError(err?.message || t("common.discordAuthErrorFallback"));
      });

    return () => {
      active = false;
    };
  }, [navigate, setUser, t]);

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "14px",
        padding: "24px",
        textAlign: "center",
        color: "#f1f5f9",
      }}
    >
      {error ? (
        <>
          <h1 style={{ margin: 0, fontFamily: "'Chakra Petch', sans-serif", fontSize: "24px" }}>
            {t("common.discordAuthFailed")}
          </h1>
          <p style={{ margin: 0, color: "#fecaca", maxWidth: "48ch" }}>{error}</p>
          <Link
            to="/"
            style={{
              padding: "10px 18px",
              borderRadius: "8px",
              background: "#5865f2",
              color: "#ffffff",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            {t("common.backHome")}
          </Link>
        </>
      ) : (
        <p style={{ margin: 0, color: "#cbd5e1", fontSize: "15px" }}>
          {t("common.discordAuthLoading")}
        </p>
      )}
    </div>
  );
}
