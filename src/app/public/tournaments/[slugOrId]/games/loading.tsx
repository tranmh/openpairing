import { Skeleton } from "@/components/ui/skeleton";

export default function PublicGamesLoading() {
  return (
    <div className="mx-auto max-w-6xl space-y-4" style={{ padding: "24px 32px" }}>
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-8 w-72" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="aspect-square w-full" />
        ))}
      </div>
    </div>
  );
}
