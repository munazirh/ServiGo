import { useState } from "react";
import { Icon } from "../../components/Icons";

interface ChartTableColumn {
  key: string;
  label: string;
}

interface ChartCardProps {
  title: string;
  subtitle?: string;
  kicker?: string;
  headline?: string;
  headlineTooltip?: string;
  delta?: { label: string; direction: "up" | "down" | "flat" };
  loading?: boolean;
  isEmpty?: boolean;
  emptyText?: string;
  headerRight?: React.ReactNode;
  tableColumns?: ChartTableColumn[];
  tableRows?: Record<string, string | number>[];
  onExportCsv?: () => void;
  variant?: "default" | "hero";
  children: React.ReactNode;
}

export function ChartCard({
  title,
  subtitle,
  kicker,
  headline,
  headlineTooltip,
  delta,
  loading = false,
  isEmpty = false,
  emptyText = "No records found for this date range.",
  headerRight,
  tableColumns,
  tableRows,
  onExportCsv,
  variant = "default",
  children,
}: ChartCardProps) {
  const [asTable, setAsTable] = useState(false);

  return (
    <section className={`adm-chart-card adm-chart-${variant}`}>
      <div className="adm-chart-head">
        <div className="adm-chart-title-block">
          {kicker && <span className="adm-kicker">{kicker}</span>}
          <div className="adm-chart-title-row">
            <h3>{title}</h3>
            {delta && (
              <span className={`adm-delta adm-delta-${delta.direction}`}>
                {delta.direction === "up" ? "▲" : delta.direction === "down" ? "▼" : "•"}{" "}
                {delta.label}
              </span>
            )}
          </div>
          {headline && (
            <div className="adm-chart-headline tnum" title={headlineTooltip || headline}>
              {headline}
            </div>
          )}
          {subtitle && <p className="adm-chart-sub">{subtitle}</p>}
        </div>

        <div className="adm-chart-actions">
          {headerRight}
          {tableColumns && tableRows && (
            <button
              type="button"
              className={`adm-ghost-btn ${asTable ? "is-active" : ""}`}
              onClick={() => setAsTable((v) => !v)}
              aria-pressed={asTable}
            >
              {asTable ? "Chart view" : "View as table"}
            </button>
          )}
          {onExportCsv && (
            <button
              type="button"
              className="adm-ghost-btn"
              onClick={onExportCsv}
              aria-label={`Export ${title} as CSV`}
            >
              Export CSV
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="adm-chart-skeleton" aria-busy="true" aria-label="Loading chart data">
          <span className="adm-skel-bar" />
          <span className="adm-skel-bar" />
          <span className="adm-skel-bar" />
        </div>
      ) : isEmpty ? (
        <div className="adm-chart-empty">
          <Icon name="calendar" size={20} />
          <p>{emptyText}</p>
        </div>
      ) : asTable && tableColumns && tableRows ? (
        <div className="adm-mini-table-wrap">
          <table className="adm-mini-table tnum">
            <thead>
              <tr>
                {tableColumns.map((c) => (
                  <th key={c.key}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, idx) => (
                <tr key={idx}>
                  {tableColumns.map((c) => (
                    <td key={c.key}>{row[c.key] ?? "—"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="adm-chart-canvas">{children}</div>
      )}
    </section>
  );
}
