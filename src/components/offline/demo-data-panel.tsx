import { isOfflineProfile } from "@/lib/offline/profile";
import { DemoDataPanelClient } from "./demo-data-panel-client";
import { HelloNotice } from "./hello-notice";

interface DemoDataPanelProps {
  /** The signed-in user is an admin (the local owner): only they load or remove. */
  isAdmin: boolean;
  /** The tournament list shows no tournament: the load is offered. */
  listEmpty: boolean;
}

/**
 * The demo data of the offline binary (docs/plans/offline-single-binary.md,
 * Phase 2c) on the tournaments page: on an empty list the card "See it in
 * action — load demo tournaments", with progress; once loaded the discreet
 * line "Demo data loaded — remove". A server component: renders nothing
 * outside the offline profile (the hosted page is unchanged), and reads the
 * state on the server so the first HTML is right. Self-contained (state,
 * requests, dialogs), so Phase 3's offline page can place it as is.
 */
export function DemoDataPanel({ isAdmin, listEmpty }: DemoDataPanelProps) {
  // Synchronous outside the profile: the hosted page renders exactly as before
  // (no async component, nothing suspends).
  if (!isOfflineProfile() || !isAdmin) return null;
  return <DemoDataPanelWithStatus listEmpty={listEmpty} />;
}

async function DemoDataPanelWithStatus({ listEmpty }: { listEmpty: boolean }) {
  const { demoDataStatus } = await import("@/lib/offline/demo-data/service");
  const status = await demoDataStatus();
  return (
    <>
      <HelloNoticeWithState />
      <DemoDataPanelClient initial={status} listEmpty={listEmpty} />
    </>
  );
}

/**
 * Phase 3c: the daily hello's first-start notice and "update available",
 * beside the demo data (the page a first start lands on). Remembers the
 * language the app is used in (the hello sends it).
 */
async function HelloNoticeWithState() {
  const { db } = await import("@/lib/db");
  const { readHelloState, updateHelloState, helloView } = await import("@/lib/offline/hello");
  const { getLocale } = await import("next-intl/server");
  let state = await readHelloState(db);
  const locale = (await getLocale()) as typeof state.locale;
  if (locale && state.locale !== locale) state = await updateHelloState(db, { locale });
  return <HelloNotice initial={helloView(state)} />;
}
