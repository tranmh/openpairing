"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export default function PublicGamesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errorPage");

  useEffect(() => {
    console.error("Public games tab error:", error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center gap-4 px-6 py-24 text-center">
      <AlertTriangle aria-hidden className="h-10 w-10 text-destructive" />
      <p className="text-sm text-muted-foreground">{t("description")}</p>
      <Button variant="outline" onClick={reset}>
        {t("tryAgain")}
      </Button>
    </div>
  );
}
