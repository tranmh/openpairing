import { createSerwistRoute } from "@serwist/turbopack";
import { precacheGlobPatterns } from "@/lib/sw/precache";
import { getRevision } from "../revision";

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } =
  createSerwistRoute({
    additionalPrecacheEntries: [{ url: "/offline", revision: getRevision() }],
    globPatterns: precacheGlobPatterns(),
    swSrc: "src/app/sw.ts",
    useNativeEsbuild: true,
  });
