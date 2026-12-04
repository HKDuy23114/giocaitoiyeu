import { useCallback, useEffect, useMemo, useState } from "react";
import { DiscordAuthContext } from "./useDiscordAuth";
import {
  clearStoredDiscordUser,
  getDiscordClientId,
  getStoredDiscordUser,
  startDiscordLogin,
} from "../utils/discordAuth";

export function DiscordAuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredDiscordUser());
  const isConfigured = Boolean(getDiscordClientId());

  useEffect(() => {
    const handleStorage = (event) => {
      if (event.key === "hsr_discord_user") {
        setUser(getStoredDiscordUser());
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const login = useCallback((returnTo) => {
    startDiscordLogin(returnTo);
  }, []);

  const logout = useCallback(() => {
    clearStoredDiscordUser();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user?.id),
      isConfigured,
      login,
      logout,
      setUser,
    }),
    [user, isConfigured, login, logout]
  );

  return (
    <DiscordAuthContext.Provider value={value}>
      {children}
    </DiscordAuthContext.Provider>
  );
}
