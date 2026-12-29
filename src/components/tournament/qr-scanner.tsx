"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

interface QrScannerProps {
  onResult: (data: string) => void;
}

export function QrScanner({ onResult }: QrScannerProps) {
  const t = useTranslations("qrScanner");
  const containerRef = useRef<HTMLDivElement>(null);
  const scannerRef = useRef<unknown>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    let started = false;

    async function startScanner() {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");

        if (!mounted || !containerRef.current) return;

        const scannerId = "qr-scanner-" + Date.now();
        const div = document.createElement("div");
        div.id = scannerId;
        containerRef.current.innerHTML = "";
        containerRef.current.appendChild(div);

        const scanner = new Html5Qrcode(scannerId);
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText) => {
            onResult(decodedText);
          },
          () => {
            // Ignore scan failures
          }
        );
        started = true;
      } catch (err) {
        if (mounted) {
          setError(
            err instanceof Error
              ? err.message
              : t("cameraError")
          );
        }
      }
    }

    startScanner();

    return () => {
      mounted = false;
      const scanner = scannerRef.current as { stop?: () => Promise<void> } | null;
      if (scanner?.stop && started) {
        scanner.stop().catch(() => {});
      }
    };
  }, [onResult, t]);

  if (error) {
    return (
      <div className="rounded-md bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div>
      <div ref={containerRef} className="mx-auto max-w-sm" />
      <p className="mt-2 text-center text-sm text-muted-foreground">
        {t("instruction")}
      </p>
    </div>
  );
}
