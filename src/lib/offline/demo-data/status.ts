/**
 * What `GET /api/offline/demo-data` answers (docs/plans/offline-single-binary.md,
 * Phase 2c): the demo data's state and the running job's progress. Types
 * only, shared by the server (`service.ts`) and the page (`src/components/offline/`).
 */

/**
 * - `none`: no demo data.
 * - `loading` / `removing`: a job runs in this server (`progress`).
 * - `loaded`: complete.
 * - `failed`: the load stopped with an error (`error`); what it made is removable.
 * - `incomplete`: a load or removal was cut off (the program was closed); removable.
 */
export type DemoDataStatusState = "none" | "loading" | "loaded" | "failed" | "incomplete" | "removing";

export interface DemoDataProgress {
  done: number;
  total: number;
  /** The seed's phase while loading (`SEED_PHASES` of `prisma/seed/run.ts`), "finishing" at the end. */
  phase?: string;
}

export interface DemoDataStatus {
  state: DemoDataStatusState;
  progress?: DemoDataProgress;
  /** Recorded demo tournaments. */
  tournamentCount: number;
  /** The last job's error, when it failed. */
  error?: string;
  /** Recorded users the last removal kept because other data still uses them. */
  keptUserCount?: number;
}

/** A tournament the user changed since the load (the DEMO_DATA_CHANGED refusal names them). */
export interface ChangedDemoTournament {
  id: string;
  name: string;
}
