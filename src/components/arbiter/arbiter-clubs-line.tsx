import { useTranslations } from "next-intl";

interface ArbiterClubsLineProps {
  organisers: { name: string; count: number }[];
}

export function ArbiterClubsLine({ organisers }: ArbiterClubsLineProps) {
  const t = useTranslations("arbiterProfile.clubs");
  if (organisers.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium">{t("organisedAt")}:</span>{" "}
      {organisers.map((o, i) => (
        <span key={o.name}>
          {o.name} ({o.count})
          {i < organisers.length - 1 ? ", " : ""}
        </span>
      ))}
    </p>
  );
}
