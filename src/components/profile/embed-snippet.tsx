"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  applyBadgeUrlOptions,
  buildEmbedSnippets,
} from "@/lib/public/embed-snippets";
import { BADGE_HEIGHT, type BadgeRatingParam } from "@/lib/public/player-badge";

/**
 * "Embed this badge" panel for a public player profile.
 *
 * Renders a live `<img>` preview of the badge plus copy-ready HTML, Markdown
 * and BBCode snippets — the three surfaces clubs actually paste into (their own
 * website, a Markdown README/Discord, a phpBB signature). Every snippet wraps
 * the badge in a link back to the profile, which is the point of the feature.
 *
 * The rating-type and trend controls rewrite the query string of the badge URL
 * handed in by the server, so the component needs no base-URL knowledge of its
 * own and stays a pure client component.
 */

const FORMATS = ["html", "markdown", "bbcode"] as const;
type Format = (typeof FORMATS)[number];

const TYPE_OPTIONS: BadgeRatingParam[] = ["dwz", "elo", "rapid", "blitz"];

const TYPE_LABEL_KEY: Record<BadgeRatingParam, string> = {
  dwz: "typeDwz",
  elo: "typeElo",
  rapid: "typeRapid",
  blitz: "typeBlitz",
};

const FORMAT_LABEL_KEY: Record<Format, string> = {
  html: "formatHtml",
  markdown: "formatMarkdown",
  bbcode: "formatBbcode",
};

const FORMAT_HINT_KEY: Record<Format, string> = {
  html: "hintHtml",
  markdown: "hintMarkdown",
  bbcode: "hintBbcode",
};

export interface EmbedSnippetProps {
  /** Public slug or profile key — used only for stable element ids. */
  slugOrId: string;
  /** Absolute badge URL as the server built it (the "auto" variant). */
  badgeUrl: string;
  /** Absolute public profile URL the badge links to. */
  profileUrl: string;
  /** Player name, for the image alt text. */
  playerName: string;
  /**
   * Rating types this player actually has. Omit to offer all four; pass the
   * subset so the picker cannot produce a badge that renders "–".
   */
  availableTypes?: BadgeRatingParam[];
}

export function EmbedSnippet({
  slugOrId,
  badgeUrl,
  profileUrl,
  playerName,
  availableTypes,
}: EmbedSnippetProps) {
  const t = useTranslations("playerProfile.embed");
  const [type, setType] = useState<BadgeRatingParam | "auto">("auto");
  const [trend, setTrend] = useState(true);

  const types =
    availableTypes && availableTypes.length > 0
      ? TYPE_OPTIONS.filter((option) => availableTypes.includes(option))
      : TYPE_OPTIONS;

  const effectiveBadgeUrl = useMemo(
    () => applyBadgeUrlOptions(badgeUrl, { type, trend }),
    [badgeUrl, type, trend],
  );

  const altText = t("imageAlt", { name: playerName });

  const snippets = useMemo(
    () =>
      buildEmbedSnippets({
        badgeUrl: effectiveBadgeUrl,
        profileUrl,
        altText,
      }),
    [effectiveBadgeUrl, profileUrl, altText],
  );

  const copy = async (format: Format) => {
    try {
      await navigator.clipboard.writeText(snippets[format]);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };

  const typeSelectId = `embed-type-${slugOrId}`;
  const trendCheckboxId = `embed-trend-${slugOrId}`;

  return (
    <section
      className="bg-form-card"
      style={{ margin: 0 }}
      aria-labelledby={`embed-heading-${slugOrId}`}
      data-testid="embed-snippet"
    >
      <h2 id={`embed-heading-${slugOrId}`} className="bg-h3 acc">
        {t("title")}
      </h2>
      <p className="text-xs text-muted-foreground" style={{ marginTop: 0 }}>
        {t("description")}
      </p>

      {/* Live preview — exactly what an embedder will see. */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "12px 0" }}>
        <span className="text-xs text-muted-foreground">{t("preview")}</span>
        <a href={profileUrl} target="_blank" rel="noopener noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={effectiveBadgeUrl}
            alt={altText}
            height={BADGE_HEIGHT}
            style={{ height: BADGE_HEIGHT, width: "auto", display: "block" }}
          />
        </a>
      </div>

      {/* Options */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 16,
          marginBottom: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Label htmlFor={typeSelectId} className="text-xs">
            {t("ratingType")}
          </Label>
          <select
            id={typeSelectId}
            className="bg-select"
            value={type}
            onChange={(event) =>
              setType(event.target.value as BadgeRatingParam | "auto")
            }
          >
            <option value="auto">{t("typeAuto")}</option>
            {types.map((option) => (
              <option key={option} value={option}>
                {t(TYPE_LABEL_KEY[option])}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Checkbox
            id={trendCheckboxId}
            checked={trend}
            onCheckedChange={(value) => setTrend(value === true)}
          />
          <Label htmlFor={trendCheckboxId} className="text-xs">
            {t("showTrend")}
          </Label>
        </div>
      </div>

      {/* Snippets */}
      <Tabs defaultValue="html" className="gap-3">
        <TabsList>
          {FORMATS.map((format) => (
            <TabsTrigger key={format} value={format}>
              {t(FORMAT_LABEL_KEY[format])}
            </TabsTrigger>
          ))}
        </TabsList>
        {FORMATS.map((format) => (
          <TabsContent key={format} value={format} className="space-y-2">
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Input
                readOnly
                value={snippets[format]}
                aria-label={t("snippetLabel", { format: t(FORMAT_LABEL_KEY[format]) })}
                onFocus={(event) => event.currentTarget.select()}
                className="font-mono text-xs"
                data-testid={`embed-snippet-${format}`}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void copy(format)}
                aria-label={t("copyAria", { format: t(FORMAT_LABEL_KEY[format]) })}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("copy")}</span>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t(FORMAT_HINT_KEY[format])}
            </p>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
