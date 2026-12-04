import { createContext, useContext } from "react";

export const DiscordAuthContext = createContext({
  user: null,
  isAuthenticated: false,
  isConfigured: false,
  login: () => {},
  logout: () => {},
  setUser: () => {},
});

export function useDiscordAuth() {
  return useContext(DiscordAuthContext);
}
