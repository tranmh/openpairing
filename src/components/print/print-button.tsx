"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PrintConfirmDialog } from "./print-confirm-dialog";

export interface PrintButtonProps {
  liveUrl: string;
  label?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  className?: string;
  /** Called when the user confirms. Defaults to window.print(). */
  onContinue?: () => void;
}

export function PrintButton({
  liveUrl,
  label,
  variant = "outline",
  size = "sm",
  className,
  onContinue,
}: PrintButtonProps) {
  const t = useTranslations("print");
  const [open, setOpen] = useState(false);
  const buttonLabel = label ?? t("printShortLabel");

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={`print:hidden ${className ?? ""}`.trim()}
        onClick={() => setOpen(true)}
      >
        <Printer className="mr-2 h-4 w-4" />
        {buttonLabel}
      </Button>
      <PrintConfirmDialog
        open={open}
        onOpenChange={setOpen}
        liveUrl={liveUrl}
        onContinue={onContinue}
      />
    </>
  );
}
