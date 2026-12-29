import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { CanonicalArbiter } from "./types";

interface ArbiterAliasesPanelProps {
  aliases: CanonicalArbiter["aliases"];
}

export function ArbiterAliasesPanel({ aliases }: ArbiterAliasesPanelProps) {
  const t = useTranslations("arbiterProfile.aliases");
  if (aliases.length === 0) return null;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{t("alsoKnownAs")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {aliases.flatMap((a) =>
          a.rawNames.map((raw) => (
            <Badge key={`${a.id}-${raw}`} variant="secondary">
              {raw}
            </Badge>
          ))
        )}
      </CardContent>
    </Card>
  );
}
