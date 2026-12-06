import "../styles/hsr-filter-icons.css";
import { useLanguage } from "../context/LanguageContext";
import { ELEMENT_OPTIONS, PATH_OPTIONS } from "../utils/hsrMeta";

const ELEMENTS = ELEMENT_OPTIONS.filter((o) => o.id !== "all");
const PATHS = PATH_OPTIONS.filter((o) => o.id !== "all");

export default function HsrFilterIcons({
  elementFilter,
  onElementChange,
  pathFilter,
  onPathChange,
}) {
  const { lang, t } = useLanguage();
  const hasFilter = elementFilter !== "all" || pathFilter !== "all";
  const isEn = lang === "en";

  return (
    <div className="hsr-icon-filters" role="group" aria-label={t("meta.filterAria")}>
      <div className="hsr-icon-group" role="group" aria-label={t("meta.elementGroup")}>
        {ELEMENTS.map((el) => {
          const active = elementFilter === el.id;
          const label = isEn ? el.enLabel : el.label;
          return (
            <button
              key={el.id}
              type="button"
              className={`hsr-icon-btn ${active ? "active" : ""}`}
              title={label}
              aria-label={`${t("meta.elementGroup")} ${label}`}
              aria-pressed={active}
              onClick={() => onElementChange(active ? "all" : el.id)}
            >
              <img src={el.icon} alt="" loading="lazy" />
            </button>
          );
        })}
      </div>

      <div className="hsr-icon-group" role="group" aria-label={t("meta.pathGroup")}>
        {PATHS.map((p) => {
          const active = pathFilter === p.id;
          const label = isEn ? p.enLabel : p.label;
          return (
            <button
              key={p.id}
              type="button"
              className={`hsr-icon-btn ${active ? "active" : ""}`}
              title={label}
              aria-label={`${t("meta.pathGroup")} ${label}`}
              aria-pressed={active}
              onClick={() => onPathChange(active ? "all" : p.id)}
            >
              <img src={p.icon} alt="" loading="lazy" />
            </button>
          );
        })}
      </div>

      {hasFilter && (
        <button
          type="button"
          className="hsr-icon-reset"
          onClick={() => {
            onElementChange("all");
            onPathChange("all");
          }}
        >
          {t("meta.clearFilter")}
        </button>
      )}
    </div>
  );
}
