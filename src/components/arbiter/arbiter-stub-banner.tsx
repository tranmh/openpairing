import Link from "next/link";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";

interface ArbiterStubBannerProps {
  displayName: string;
}

export function ArbiterStubBanner({ displayName }: ArbiterStubBannerProps) {
  const t = useTranslations("arbiterProfile.stub");
  return (
    <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/20">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm">
          {t("claimDescription", { name: displayName })}
        </p>
        <Link
          href="/login?next=/account/profile"
          className={cn(buttonVariants({ variant: "default", size: "default" }))}
        >
          {t("claimCta")}
        </Link>
      </CardContent>
    </Card>
  );
}
