// REST → MCP result mapping (docs/plans/mcp-full-surface.md B9).
//
//  4xx/5xx → isError + text "HTTP <status>: <error>" + structuredContent
//            { status, error, code, details }
//  json    → text JSON (optionally trimmed)
//  text/*  → text
//  binary  → embedded resource openpairing://files/<name> with `blob`
//            (≤ MCP_MAX_FILE_BYTES decoded, else an error naming the REST path)
//  empty   → { ok: true, status }

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ApiCallError, CallApiResult } from "./api-client";

/** Largest decoded file an MCP tool result may embed (4 MB). */
export const MCP_MAX_FILE_BYTES = 4 * 1024 * 1024;

export function jsonResult(data: unknown): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) ?? "null" }] };
}

export function textResult(text: string, mimeType?: string): CallToolResult {
  return {
    content: [{ type: "text", text }],
    ...(mimeType ? { _meta: { mimeType } } : {}),
  };
}

export function errorResult(message: string, structured?: Record<string, unknown>): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    ...(structured ? { structuredContent: structured } : {}),
  };
}

/** Decoded byte length of a base64 string without allocating the buffer. */
export function base64ByteLength(b64: string): number {
  const clean = b64.replace(/\s/g, "");
  if (clean.length === 0) return 0;
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.floor((clean.length * 3) / 4) - padding;
}

function safeFilename(name: string): string {
  const cleaned = name.replace(/[^\w.\-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "download.bin";
}

export interface FileResultInput {
  base64: string;
  mimeType: string;
  filename: string;
  /** REST path the caller can download from directly when the file is too large. */
  restPath?: string;
  /** HTTP method of that REST call, named in the "too large" hint. Default "GET". */
  restMethod?: string;
}

export function fileResult({
  base64,
  mimeType,
  filename,
  restPath,
  restMethod = "GET",
}: FileResultInput): CallToolResult {
  const bytes = base64ByteLength(base64);
  const name = safeFilename(filename);
  if (bytes > MCP_MAX_FILE_BYTES) {
    return errorResult(
      `File too large to return through MCP (${bytes} bytes, max ${MCP_MAX_FILE_BYTES}). ` +
        (restPath
          ? `Download it from the REST endpoint directly: ${restMethod} ${restPath}`
          : "Download it from the REST endpoint directly."),
      {
        code: "fileTooLarge",
        bytes,
        maxBytes: MCP_MAX_FILE_BYTES,
        ...(restPath ? { restPath, restMethod } : {}),
      },
    );
  }
  const uri = `openpairing://files/${encodeURIComponent(name)}`;
  return {
    content: [
      { type: "text", text: `File ${name} (${mimeType}, ${bytes} bytes) attached as ${uri}.` },
      { type: "resource", resource: { uri, mimeType, blob: base64 } },
    ],
  };
}

/**
 * The `block` of an explained-block answer (409 `{ error, code, block }`,
 * docs/plans/arbiter-flexibility.md): what is blocked and why, whether it can
 * be accepted and with which acknowledgement, and the ways out.
 */
interface ErrorBlock {
  code: string;
  reason: string;
  consequence?: string | null;
  overridable?: boolean;
  ack?: string | null;
  workarounds?: { id: string; label?: string; href?: string }[];
}

function isErrorBlock(value: unknown): value is ErrorBlock {
  if (!value || typeof value !== "object") return false;
  const b = value as Partial<ErrorBlock>;
  return typeof b.code === "string" && typeof b.reason === "string";
}

/** The block as text for the agent: reason, how to accept it (or that it cannot be), the ways out. */
function describeBlock(block: ErrorBlock): string {
  const lines = [`Blocked (${block.code}): ${block.reason}`];
  if (block.overridable && block.ack) {
    if (block.consequence) lines.push(`Accepting: ${block.consequence}`);
    lines.push(`To accept, resend with acknowledge: ["${block.ack}"].`);
  } else {
    lines.push("This block cannot be acknowledged; use a way out.");
  }
  const ways = (block.workarounds ?? []).map((w) => `${w.label ?? w.id}${w.href ? ` (${w.href})` : ""}`);
  if (ways.length > 0) lines.push(`Ways out: ${ways.join("; ")}`);
  return lines.join("\n");
}

function errorFields(res: CallApiResult): { error: string; code?: string; details?: unknown; block?: ErrorBlock } {
  if (res.bodyKind === "json" && res.json && typeof res.json === "object") {
    const j = res.json as { error?: unknown; code?: unknown; details?: unknown; block?: unknown };
    return {
      error: typeof j.error === "string" ? j.error : `HTTP ${res.status}`,
      ...(typeof j.code === "string" ? { code: j.code } : {}),
      ...(j.details !== undefined ? { details: j.details } : {}),
      ...(isErrorBlock(j.block) ? { block: j.block } : {}),
    };
  }
  if (res.bodyKind === "text" && res.text.trim()) {
    return { error: res.text.trim().slice(0, 500) };
  }
  return { error: `HTTP ${res.status}` };
}

export interface ApiResultOptions {
  /** Applied to a successful JSON body unless the tool was asked for verbose output. */
  trim?: (json: unknown) => unknown;
  /** Fallback filename for binary bodies without Content-Disposition. */
  filename?: string;
  /** REST path named in the "too large" error for binary bodies. */
  restPath?: string;
  /** HTTP method of that REST call (default "GET"). */
  restMethod?: string;
}

export function apiResult(res: CallApiResult, opts: ApiResultOptions = {}): CallToolResult {
  if (!res.ok || res.status >= 400) {
    const { error, code, details, block } = errorFields(res);
    let text = `HTTP ${res.status}: ${error}`;
    if (details !== undefined) {
      const rendered = JSON.stringify(details);
      if (rendered) text += `\nDetails: ${rendered.length > 2000 ? rendered.slice(0, 2000) + "…" : rendered}`;
    }
    if (block) text += `\n${describeBlock(block)}`;
    return errorResult(text, {
      status: res.status,
      error,
      code: code ?? null,
      details: details ?? null,
      ...(block ? { block } : {}),
    });
  }
  switch (res.bodyKind) {
    case "json":
      return jsonResult(opts.trim ? opts.trim(res.json) : res.json);
    case "text":
      return textResult(res.text, res.contentType || undefined);
    case "binary":
      return fileResult({
        base64: res.base64,
        mimeType: res.contentType.split(";")[0]?.trim() || "application/octet-stream",
        filename: res.filename ?? opts.filename ?? "download.bin",
        restPath: opts.restPath,
        restMethod: opts.restMethod,
      });
    case "empty":
      return jsonResult({ ok: true, status: res.status });
  }
}

/** Map a thrown dispatcher error (bad path, timeout, size cap, callApiJson non-2xx). */
export function apiErrorResult(err: ApiCallError): CallToolResult {
  let text = `HTTP ${err.status}: ${err.error}`;
  if (err.details !== undefined) {
    const rendered = JSON.stringify(err.details);
    if (rendered) text += `\nDetails: ${rendered.length > 2000 ? rendered.slice(0, 2000) + "…" : rendered}`;
  }
  return errorResult(text, {
    status: err.status,
    error: err.error,
    code: err.code ?? null,
    details: err.details ?? null,
  });
}
