/**
 * Field-level markup helpers (error line, muted help line) shared by the
 * TournamentForm sections and the wizard steps.
 */

export const errMsg = (msg?: string | undefined) =>
  msg ? (
    <p style={{ fontSize: "0.75rem", color: "var(--bg-err)" }}>{msg}</p>
  ) : null;
export const help = (text: string) => (
  <small style={{ color: "var(--bg-muted)", fontSize: "0.6875rem", marginTop: 4 }}>{text}</small>
);
