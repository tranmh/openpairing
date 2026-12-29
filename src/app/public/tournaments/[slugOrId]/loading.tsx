import { Skeleton } from "@/components/ui/skeleton";

export default function PublicTournamentLoading() {
  return (
    <div className="bg">
      <div className="bg-hero">
        <div className="mx-auto max-w-6xl" style={{ paddingTop: 8 }}>
          <Skeleton className="h-3 w-32 mb-3" />
          <Skeleton className="h-9 w-2/3 max-w-md mb-4" />
          <div className="flex gap-6 mt-4">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
      </div>
      <div className="bg-tabs">
        <div
          className="mx-auto max-w-6xl"
          style={{ display: "flex", gap: 18, width: "100%", padding: "14px 0" }}
        >
          {[0, 1, 2, 3, 4, 5].map((t) => (
            <Skeleton key={t} className="h-4 w-20" />
          ))}
        </div>
      </div>
      <main
        className="mx-auto max-w-6xl"
        style={{ padding: "24px 32px", display: "flex", flexDirection: "column", gap: 12 }}
      >
        {[0, 1, 2, 3, 4, 5, 6, 7].map((row) => (
          <Skeleton key={row} className="h-8 w-full" />
        ))}
      </main>
    </div>
  );
}
