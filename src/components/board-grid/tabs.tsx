import Link from "next/link";

interface TabsProps {
  items: { label: string; href: string }[];
  active: string;
}

/**
 * Server-rendered tabs: each tab is a real link so they work without
 * JavaScript and the active state survives a hard refresh. `active`
 * matches against `item.label`.
 */
export function Tabs({ items, active }: TabsProps) {
  return (
    <div className="bg-tabs" role="tablist">
      {items.map((item) => (
        <Link
          key={item.label}
          href={item.href}
          className={`t ${item.label === active ? "on" : ""}`}
          role="tab"
          aria-selected={item.label === active}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}
