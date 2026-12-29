"use client";

interface Player {
  id: string;
  name: string;
}

interface Props {
  players: Player[];
  activePlayerId: string;
  onChange: (id: string) => void;
}

export function PortalPlayerSwitcher({ players, activePlayerId, onChange }: Props) {
  if (players.length < 2) return null;

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 6,
        background: "var(--bg-bg2)",
        border: "1px solid var(--bg-rule)",
        padding: 8,
      }}
    >
      {players.map((p) => {
        const isActive = p.id === activePlayerId;
        return (
          <button
            key={p.id}
            type="button"
            className={isActive ? "bg-chip on" : "bg-chip"}
            onClick={() => onChange(p.id)}
            aria-pressed={isActive}
          >
            {p.name}
          </button>
        );
      })}
    </div>
  );
}
