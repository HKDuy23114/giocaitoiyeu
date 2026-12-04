import "../styles/hsr-filter-icons.css";
import { ELEMENT_OPTIONS, PATH_OPTIONS } from "../utils/hsrMeta";

const ELEMENTS = ELEMENT_OPTIONS.filter((o) => o.id !== "all");
const PATHS = PATH_OPTIONS.filter((o) => o.id !== "all");

export default function HsrFilterIcons({
  elementFilter,
  onElementChange,
  pathFilter,
  onPathChange,
}) {
  const hasFilter = elementFilter !== "all" || pathFilter !== "all";

  return (
    <div className="hsr-icon-filters" role="group" aria-label="Lọc theo Nguyên tố và Vận mệnh">
      <div className="hsr-icon-group" role="group" aria-label="Nguyên tố">
        {ELEMENTS.map((el) => {
          const active = elementFilter === el.id;
          return (
            <button
              key={el.id}
              type="button"
              className={`hsr-icon-btn ${active ? "active" : ""}`}
              title={el.label}
              aria-label={`Nguyên tố ${el.label}`}
              aria-pressed={active}
              onClick={() => onElementChange(active ? "all" : el.id)}
            >
              <img src={el.icon} alt="" loading="lazy" />
            </button>
          );
        })}
      </div>

      <div className="hsr-icon-group" role="group" aria-label="Vận mệnh">
        {PATHS.map((p) => {
          const active = pathFilter === p.id;
          return (
            <button
              key={p.id}
              type="button"
              className={`hsr-icon-btn ${active ? "active" : ""}`}
              title={p.label}
              aria-label={`Vận mệnh ${p.label}`}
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
          Bỏ lọc hệ
        </button>
      )}
    </div>
  );
}
