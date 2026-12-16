import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { translate } from "../i18n";

const STORAGE_KEY = "hsr_lang";
const DEFAULT_LANG = "en";
// Language switcher UI is temporarily disabled; keep vi translations intact for future re-enable.
const ALLOW_LANG_SWITCH = false;

const LanguageContext = createContext({
  lang: DEFAULT_LANG,
  setLang: () => {},
  toggleLang: () => {},
  t: (key) => key,
});

function getInitialLang() {
  if (!ALLOW_LANG_SWITCH) {
    return DEFAULT_LANG;
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "vi") {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return DEFAULT_LANG;
}

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(getInitialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    if (!ALLOW_LANG_SWITCH) return;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore storage write errors
    }
  }, [lang]);

  const setLang = useCallback((nextLang) => {
    if (!ALLOW_LANG_SWITCH) return;
    if (nextLang === "en" || nextLang === "vi") {
      setLangState(nextLang);
    }
  }, []);

  const toggleLang = useCallback(() => {
    if (!ALLOW_LANG_SWITCH) return;
    setLangState((prev) => (prev === "vi" ? "en" : "vi"));
  }, []);

  const t = useCallback(
    (key, params) => translate(lang, key, params),
    [lang]
  );

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLanguage() {
  return useContext(LanguageContext);
}
