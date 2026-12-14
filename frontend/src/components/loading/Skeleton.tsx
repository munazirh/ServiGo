export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <section className="adm-table-card" aria-busy="true" aria-label="Loading table data">
      <div className="sg-skel-stack">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="sg-skel sg-skel-row" />
        ))}
      </div>
    </section>
  );
}

export function CardsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="adm-catalog-grid" role="status" aria-busy="true" aria-label="Loading cards">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="sg-skel sg-skel-panel" />
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="adm-screen" role="status" aria-busy="true" aria-label="Loading dashboard">
      <div className="sg-skel sg-skel-hero" />
      <div className="adm-kpi-grid">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="sg-skel sg-skel-kpi" />
        ))}
      </div>
      <div className="adm-grid-3">
        <div className="sg-skel sg-skel-panel" />
        <div className="sg-skel sg-skel-panel" />
        <div className="sg-skel sg-skel-panel" />
      </div>
    </div>
  );
}

export function SplitInboxSkeleton() {
  return (
    <div className="adm-inbox-shell" role="status" aria-busy="true" aria-label="Loading tickets">
      <div className="sg-skel sg-skel-hero" />
      <div className="sg-skel sg-skel-hero" />
    </div>
  );
}

export function DrawerSkeleton() {
  return (
    <div className="sg-skel-stack" role="status" aria-busy="true" aria-label="Loading details">
      <div className="sg-skel sg-skel-row" />
      <div className="sg-skel sg-skel-kpi" />
      <div className="sg-skel sg-skel-panel" />
    </div>
  );
}
