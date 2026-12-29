/**
 * What the offline profile's database packages resolve to in a hosted build
 * (`src/lib/offline/build.ts`, Turbopack `resolveAlias`): the hosted build
 * neither bundles nor traces PGlite, nor the demo-data seed. The names exist so the offline modules
 * compile; using one means the offline profile was switched on in a build
 * made without it — refused with the way out.
 */
const MESSAGE =
  "The offline profile is not part of this build: build it with OPENPAIRING_BUILD=offline (docs/plans/offline-single-binary.md).";

function refuse(): never {
  throw new Error(MESSAGE);
}

export class PGlite {
  static create(): never {
    return refuse();
  }
  constructor() {
    refuse();
  }
}

export class PrismaPGlite {
  constructor() {
    refuse();
  }
}

export class NodeFS {
  constructor() {
    refuse();
  }
  init(): never {
    return refuse();
  }
}

export const pg_trgm = {
  name: "pg_trgm",
  setup: refuse,
};

/** The demo-data seed (`seed-module.ts`, aliased here in a hosted build: the seed is not part of it). */
export const SEED_TOURNAMENT_COUNT = 0;

export function seedDatabase(): never {
  return refuse();
}
