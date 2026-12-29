import { Skeleton } from "@/components/ui/skeleton";

export default function ArchiveLoading() {
  return (
    <div className="bg">
      <div style={{ padding: "28px 32px 18px", borderBottom: "1px solid var(--bg-rule)" }}>
        <Skeleton className="mb-2 h-8 w-64" />
      </div>
      <div style={{ padding: "20px 32px 8px", display: "flex", gap: 8 }}>
        {[0, 1, 2, 3, 4].map((y) => (
          <Skeleton key={y} className="h-7 w-16" />
        ))}
      </div>
      <div
        style={{
          padding: "12px 32px 48px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 14,
        }}
      >
        {[0, 1, 2, 3, 4, 5].map((card) => (
          <div key={card} className="bg-panel">
            <div className="bg-panel-pad">
              <Skeleton className="mb-2 h-3 w-16" />
              <Skeleton className="mb-3 h-5 w-3/4" />
              <Skeleton className="mb-1 h-3 w-1/2" />
              <Skeleton className="h-3 w-2/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
