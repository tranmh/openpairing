export type NotifyCategory =
  | "BACKUP_FAILED"
  | "BACKUP_MISSING"
  | "HTTP_5XX"
  | "HTTP_4XX"
  | "IMPORT_FAILED"
  | "CRON_FAILED"
  | "STARTUP_FAILED"
  | "UNCAUGHT_EXCEPTION";

export const ALL_NOTIFY_CATEGORIES: readonly NotifyCategory[] = [
  "BACKUP_FAILED",
  "BACKUP_MISSING",
  "HTTP_5XX",
  "HTTP_4XX",
  "IMPORT_FAILED",
  "CRON_FAILED",
  "STARTUP_FAILED",
  "UNCAUGHT_EXCEPTION",
] as const;
