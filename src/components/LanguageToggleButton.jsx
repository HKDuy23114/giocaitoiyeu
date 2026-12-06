import { useLanguage } from "../context/LanguageContext";

export default function LanguageToggleButton({ compact = false }) {
  const { lang, toggleLang, t } = useLanguage();
  const isEn = lang === "en";

  return (
    <button
      type="button"
      className={`theme-toggle-btn lang-toggle-btn${compact ? " compact" : ""}`}
      onClick={toggleLang}
      aria-label={t("common.switchLangAria")}
      title={t("common.switchLangTitle")}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
        <path d="M2 12h20" />
      </svg>
      <span>{isEn ? "EN" : "VI"}</span>
    </button>
  );
}
