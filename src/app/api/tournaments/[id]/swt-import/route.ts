import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { createRestoreSafetyBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { ackSearchParams, isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import { sha256Bytes } from "@/lib/ingest/hash";
import { loadOverwriteCurrent, overwriteTournamentFromSwt, SwtOverwriteRefusedError } from "@/lib/ingest/overwrite";
import { planSwtOverwrite, type OverwriteIncoming } from "@/lib/ingest/overwrite-plan";
import { parseSwt } from "@/lib/parsers/swt";
import { SWT_MAX_FILE_BYTES } from "@/lib/validations/swt-import";
import { blockPayload } from "@/lib/blocks/response";
import { overwriteConfirmationBlock, overwriteRefusalBlock, swtParseRefusalResponse } from "@/lib/api/swt";
import { authed, blocked, blockTranslator, pass, route, readForm } from "@/lib/api/route";

export const runtime = "nodejs";
export const maxDuration = 60;

type Params = { id: string };

/**
 * Update an existing tournament from a SwissChess `.SWT` file
 * (docs/plans/jonas-swt-overwrite-remarks-age-class.md, A4): the tournament
 * becomes the file's mirror — players matched one-to-one (never guessed),
 * rounds and results the file's, the tournament's settings kept.
 *
 * - `?preview=1`: nothing is written; 200 `{ preview, unchanged, report,
 *   confirmations: [block payload], warnings }`. A refused file answers as
 *   below.
 * - A file the decoder refuses: 400 `{ error, code, reason, where?,
 *   expected, whatToDo, details }`.
 * - A mapping it refuses (ambiguous rows, another kind of tournament, an
 *   unsupported tournament): the class-ii 409 `{ error, code, block, rows,
 *   expected, whatToDo, refusals }`.
 * - What it replaces is confirmed once per kind (class-i 409s, `?ack=` or the
 *   form field `acknowledge`): SWT_OVERWRITE (first update of a tournament
 *   not created from the file), SWT_OVERWRITE_COMPLETED,
 *   SWT_OVERWRITE_OTHER_TOURNAMENT, SWT_OVERWRITE_FILE_BEHIND,
 *   SWT_OVERWRITE_REMOVES_LINKED, SWT_OVERWRITE_LEAGUE_DATA (team leagues,
 *   final review M4: lineups, match reports and postponement requests go;
 *   match dates, venues and remarks are carried by round and team pair).
 * - A file with nothing new: 200 `{ unchanged: true }`, nothing written.
 * - Otherwise a BEFORE_SWT_OVERWRITE backup first, then one transaction
 *   that plans again under the locks (a change meanwhile is refused or asked
 *   again, nothing written); 200 `{ id, unchanged: false, report, warnings,
 *   backupId, status }`.
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/swt-import",
  { ns: "apiError" },
  async (request, { id }) => {
    const { permission, session } = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(permission));
    const tApi = await getTranslations("apiError");

    const formData = await readForm(request);
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: tApi("missingFile") }, { status: 400 });
    }
    if (file.size > SWT_MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: tApi("fileTooLarge"), details: { size: file.size, max: SWT_MAX_FILE_BYTES } },
        { status: 413 },
      );
    }
    const searchParams = ackSearchParams(request);
    const preview = searchParams?.get("preview") === "1";
    const acks = parseAcknowledgements({
      searchParams,
      body: { acknowledge: formData.getAll("acknowledge").filter((v): v is string => typeof v === "string") },
    });

    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseSwt(bytes, { fileName: file.name });
    if (!parsed.ok) return swtParseRefusalResponse(parsed.error.toJSON());
    const incoming: OverwriteIncoming =
      parsed.kind === "team" ? { kind: "team", input: parsed.input } : { kind: "individual", input: parsed.input };

    // The plan before anything is written: the preview, the refusals and the
    // confirmations to ask. The write plans again under its locks.
    const loaded = await loadOverwriteCurrent(db, id);
    if (!loaded) return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    const plan = planSwtOverwrite(loaded.current, incoming);
    if (!plan.ok) blocked(await overwriteRefusalBlock(plan.refusals), id);
    const warnings = plan.warnings;

    if (preview) {
      const translate = await blockTranslator();
      return NextResponse.json({
        preview: true,
        unchanged: plan.report.unchanged,
        report: plan.report,
        confirmations: plan.confirmations.map((c) => blockPayload(overwriteConfirmationBlock(c), translate, id)),
        warnings,
      });
    }
    if (plan.report.unchanged) {
      return NextResponse.json({ id, unchanged: true, report: plan.report, warnings });
    }
    const pending = plan.confirmations.find((c) => !isAcknowledged(c.code, acks));
    if (pending) blocked(overwriteConfirmationBlock(pending, { report: plan.report }), id);

    // Every overwrite can be undone: the current state is stored first; no
    // snapshot, no overwrite.
    const backupId = await createRestoreSafetyBackup(id, "BEFORE_SWT_OVERWRITE");

    let result;
    try {
      result = await overwriteTournamentFromSwt(id, incoming, {
        sourceContentHash: sha256Bytes(bytes),
        // Under the locks: something changed since the plan above (a result
        // entered, a player added) may ask a confirmation this request did
        // not give. The 409 rolls the transaction back.
        confirm: (locked) => {
          const ask = locked.confirmations.find((c) => !isAcknowledged(c.code, acks));
          if (ask) blocked(overwriteConfirmationBlock(ask, { report: locked.report }), id);
        },
        beforeWrite: async (tx, locked) => {
          await logAudit(
            {
              tournamentId: id,
              actor: userActor(session),
              // No audit type of its own (that needs an enum migration): a
              // restore-like replacement, told apart by `source`.
              type: "TOURNAMENT_RESTORED",
              entity: { type: "tournament", id },
              meta: {
                source: "SWT_OVERWRITE",
                fileName: file.name,
                backupId,
                ...locked.report.counts,
                roundsInFile: locked.report.rounds.inFile,
              },
            },
            tx,
          );
          for (const c of locked.confirmations) {
            await logAudit(
              {
                tournamentId: id,
                actor: userActor(session),
                type: "BLOCK_OVERRIDDEN",
                entity: { type: "tournament", id },
                meta: { block: c.code, action: "swtOverwrite", ...c.params },
              },
              tx,
            );
          }
        },
      });
    } catch (error) {
      // A refusal only the locked rows show (a player added meanwhile).
      if (error instanceof SwtOverwriteRefusedError) {
        // No refusal: the tournament was deleted meanwhile.
        if (error.refusals.length === 0) return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
        blocked(await overwriteRefusalBlock(error.refusals), id);
      }
      throw error;
    }

    return NextResponse.json({
      id,
      unchanged: result.unchanged,
      report: result.plan.report,
      warnings: result.plan.warnings,
      backupId,
      status: result.status,
    });
  },
);
