// Dumps the English help content object to JSON on stdout so the Python
// translation pipeline can consume it without parsing TypeScript.
// content.ts has no default export, but tsx/esbuild's CJS interop exposes the
// named exports under the default binding at runtime — hence the cast.
// @ts-expect-error -- runtime default-binding interop (see comment above)
import mod from "../../src/app/help/content";

const { contentEn } = mod as unknown as typeof import("../../src/app/help/content");
process.stdout.write(JSON.stringify(contentEn, null, 2));
