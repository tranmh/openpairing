/**
 * Names the server GENERATES and PERSISTS for a pipeline (besides the preset
 * stage names in presets.ts): the implicit stage of a classic tournament, an
 * inserted playoff stage, and the labels of round-robin groups. They are
 * stored in `Stage.name` / `StageGroup.label` and shown on public pages,
 * standings and exports, so they are written in the locale of whoever caused
 * them — not in German for everybody.
 *
 * The functions that build them stay pure: they take a translator for the
 * `stages` namespace. Routes pass `getStageNameTranslator(request.headers)`
 * (src/lib/api/stage-name-translator.ts: the x-openpairing-name-locale
 * header, else the request locale). Creators with no acting user (the
 * implicit-stage self-heal of legacy/restored tournaments) use the
 * application default locale. The German texts are exactly the names that
 * were hardcoded before, so German output is unchanged and existing rows are
 * never renamed.
 *
 * Nothing derives meaning from these texts: a playoff stage is recognized by
 * `Stage.isPlayoff`, a group by `StageGroup.index`/id.
 */
export const GENERATED_STAGE_NAME_KEYS = [
  "defaultStageName.main",
  "defaultStageName.playoff",
  "defaultStageName.playoffForGroup",
  "defaultGroupName",
] as const;

export type GeneratedStageNameKey = (typeof GENERATED_STAGE_NAME_KEYS)[number];

/** Translator for the `stages` namespace (next-intl's `t` fits as is). */
export type StageNameTranslator = (
  key: GeneratedStageNameKey,
  values?: Record<string, string>,
) => string;
