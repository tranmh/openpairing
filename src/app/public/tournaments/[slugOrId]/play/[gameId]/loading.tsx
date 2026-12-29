import { Skeleton } from "@/components/ui/skeleton";

export default function PlayGameLoading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-6 lg:px-8">
      <Skeleton className="mb-3 h-6 w-64" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,560px)_minmax(280px,1fr)]">
        <Skeleton className="aspect-square w-full max-w-[560px]" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}
