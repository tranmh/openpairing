"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { HighlightType } from "@/generated/prisma/client";

export interface HighlightLite {
  id: string;
  type: HighlightType;
  payload: Record<string, unknown>;
}

interface Props {
  highlights: HighlightLite[];
  onDismiss: (id: string) => void;
  onShare: (id: string) => void;
}

export function PortalHighlightToast({ highlights, onDismiss, onShare }: Props) {
  const t = useTranslations("highlights");

  useEffect(() => {
    for (const h of highlights) {
      const title = t(`${h.type}.title` as `${HighlightType}.title`);
      const description = t(`${h.type}.description` as `${HighlightType}.description`);
      toast(`🏆 ${title}`, {
        description,
        action: {
          label: t("share"),
          onClick: () => onShare(h.id),
        },
        onDismiss: () => onDismiss(h.id),
        duration: 30_000,
      });
    }
  }, [highlights, onDismiss, onShare, t]);

  return null;
}
