import { Skeleton } from "@/components/ui/skeleton";

export default function BroadcastLoading() {
  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 space-y-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
