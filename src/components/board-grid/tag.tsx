interface TagProps {
  variant?: "default" | "live" | "warn" | "ok" | "err" | "muted";
  children: React.ReactNode;
  dot?: boolean;
}

export function Tag({ variant = "default", dot, children }: TagProps) {
  const cls = variant === "default" ? "bg-tag" : `bg-tag ${variant}`;
  return (
    <span className={cls}>
      {dot && <span className="dot" />}
      {children}
    </span>
  );
}
