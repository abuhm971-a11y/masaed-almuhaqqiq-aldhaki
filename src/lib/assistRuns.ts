import type { Editor } from "@tiptap/core";
import { Mark, type Node as PMNode } from "@tiptap/pm/model";

/** A stretch of plain text with uniform formatting inside one block. Runs
 * stop at footnote markers (atomic nodes) and wherever the formatting
 * changes, so replacing a run can never delete a marker or flatten bold,
 * italic, etc. */
export type Run = { from: number; to: number; text: string; marks: readonly Mark[] };

export type AssistScope = "auto" | "paragraph" | "all";

export type RewriteAction = "tashkeel" | "tasheeh" | "hamzat" | "tarqeem";

export function collectRuns(doc: PMNode, from: number, to: number): Run[] {
  const runs: Run[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return true;
    const start = Math.max(pos, from);
    const end = Math.min(pos + node.nodeSize, to);
    if (end <= start) return false;
    const text = node.text!.slice(start - pos, end - pos);
    const last = runs[runs.length - 1];
    if (last && last.to === start && Mark.sameSet(last.marks, node.marks)) {
      last.to = end;
      last.text += text;
    } else {
      runs.push({ from: start, to: end, text, marks: node.marks });
    }
    return false;
  });
  return runs.filter((r) => r.text.trim().length > 0);
}

/** The document range a scope refers to. "auto" is the selection when there
 * is one, otherwise the paragraph the cursor is in. */
export function scopeRange(editor: Editor, scope: AssistScope): { from: number; to: number } {
  const { selection, doc } = editor.state;
  if (scope === "all") return { from: 0, to: doc.content.size };
  if (scope === "auto" && !selection.empty) return { from: selection.from, to: selection.to };
  return { from: selection.$from.start(), to: selection.$from.end() };
}

/** Groups runs into batches of at most `maxChars` (a single longer run
 * still forms its own batch). */
export function chunkRuns(runs: readonly Run[], maxChars = 2500): Run[][] {
  const batches: Run[][] = [];
  let current: Run[] = [];
  let size = 0;
  for (const r of runs) {
    if (current.length && size + r.text.length > maxChars) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(r);
    size += r.text.length;
  }
  if (current.length) batches.push(current);
  return batches;
}

export const SEP = "⟦§⟧";
const SEP_RE = /\s*⟦§⟧\s*/;
export const SEP_NOTICE =
  "ملاحظة: النص مقسَّم بعلامة ⟦§⟧ بين مقاطعه؛ أبقِ هذه العلامة في مكانها دون تغيير ولا تكرر هذه الملاحظة.";

export const joinBatch = (texts: readonly string[]) =>
  texts.length === 1 ? texts[0] : `${SEP_NOTICE}\n\n${texts.join(`\n${SEP}\n`)}`;

/** Splits a batch reply back into one text per run; null if the model did
 * not keep the separators (the caller then asks run by run). */
export function splitBatch(reply: string, count: number): string[] | null {
  if (count === 1) return [reply.trim()];
  const body = reply.replace(SEP_NOTICE, "").trim();
  const parts = body.split(SEP_RE).map((p) => p.trim());
  return parts.length === count ? parts : null;
}

/** `reply` with the leading/trailing whitespace of `original` restored. */
export function keepEdgeSpace(original: string, reply: string): string {
  const lead = original.match(/^\s*/)![0];
  const trail = original.match(/\s*$/)![0];
  return lead + reply.trim() + trail;
}

const DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;
const squash = (s: string) => s.replace(DIACRITICS, "").replace(/\s+/g, " ").trim();

/** Rejects replies that are clearly not a faithful rewrite (commentary,
 * truncation, changed words). Returns an Arabic reason, or null if fine. */
export function validateRewrite(action: RewriteAction, original: string, reply: string): string | null {
  if (!reply.trim()) return "ردّ فارغ";
  if (action === "tashkeel" && squash(reply) !== squash(original)) {
    return "غيّر النموذج كلمات النص بدل أن يشكّلها فقط";
  }
  const ratio = reply.length / original.length;
  if (ratio < 0.5 || ratio > 4) return "طول الردّ غير معقول، ولعلّه شرحٌ أو بترٌ للنص";
  return null;
}

export type RunResult = { text: string | null; error: string | null; cached?: boolean };

/** Remembers validated results so the same text is never paid for twice. */
export type ResultCache = { get(key: string): string | undefined; set(key: string, value: string): void };
export const cacheKey = (task: string, text: string) => `${task}\u0000${text}`;

/** Runs the whole job: batches in parallel (limited), each batch split back
 * into per-run results; a batch whose separators were lost is redone run by
 * run. Results already in `cache` are reused without a call. Never throws
 * for a model/network failure — failed runs carry their reason and the rest
 * still succeed. `assist` is bound to the task and provider by the caller. */
export async function processRuns(
  runs: readonly Run[],
  action: RewriteAction,
  assist: (text: string) => Promise<string>,
  opts: {
    concurrency?: number;
    maxChars?: number;
    signal?: AbortSignal;
    cache?: ResultCache;
    onProgress?: (done: number, total: number) => void;
  } = {}
): Promise<RunResult[]> {
  const { concurrency = 2, maxChars = 2500, signal, cache, onProgress } = opts;
  const index = new Map(runs.map((r, i) => [r, i]));
  const results: RunResult[] = runs.map(() => ({ text: null, error: "لم تُعالَج" }));
  let done = 0;
  let next = 0;

  const pending: Run[] = [];
  for (const r of runs) {
    const hit = cache?.get(cacheKey(action, r.text));
    if (hit !== undefined) {
      results[index.get(r)!] = { text: hit, error: null, cached: true };
      done++;
    } else pending.push(r);
  }
  if (done) onProgress?.(done, runs.length);
  const batches = chunkRuns(pending, maxChars);

  const settle = (run: Run, reply: string | null, error: string | null) => {
    const i = index.get(run)!;
    if (reply === null) return void (results[i] = { text: null, error });
    const bad = validateRewrite(action, run.text, reply);
    if (bad) results[i] = { text: null, error: bad };
    else {
      // The model's reply is trimmed; the run's own edge whitespace is what
      // keeps neighbouring words (and footnote markers) from gluing together.
      const fixed = keepEdgeSpace(run.text, reply);
      results[i] = { text: fixed, error: null };
      cache?.set(cacheKey(action, run.text), fixed);
    }
  };

  const single = async (run: Run) => {
    try {
      settle(run, (await assist(run.text)).trim(), null);
    } catch (e) {
      settle(run, null, e instanceof Error ? e.message : "تعذّر التنفيذ");
    }
  };

  const worker = async () => {
    while (next < batches.length && !signal?.aborted) {
      const batch = batches[next++];
      try {
        const reply = await assist(joinBatch(batch.map((r) => r.text)));
        const parts = splitBatch(reply, batch.length);
        if (parts) batch.forEach((r, k) => settle(r, parts[k], null));
        else for (const r of batch) await single(r); // separators lost: ask run by run
      } catch (e) {
        const msg = e instanceof Error ? e.message : "تعذّر التنفيذ";
        batch.forEach((r) => settle(r, null, msg));
      }
      done += batch.length;
      onProgress?.(done, runs.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, worker));
  return results;
}

/** Applies the accepted replacements in ONE transaction (one undo step),
 * from the end backwards so earlier positions stay valid. A run is skipped
 * if its text changed while the job was running. Returns how many were
 * applied and how many were skipped for that reason. */
export function applyRuns(
  editor: Editor,
  runs: readonly Run[],
  results: readonly RunResult[]
): { applied: number; stale: number } {
  const { state, view } = editor;
  let tr = state.tr;
  let applied = 0;
  let stale = 0;
  for (let i = runs.length - 1; i >= 0; i--) {
    const text = results[i]?.text;
    const run = runs[i];
    if (text == null || text === run.text) continue;
    if (state.doc.textBetween(run.from, run.to) !== run.text) {
      stale++;
      continue;
    }
    tr = tr.replaceWith(run.from, run.to, state.schema.text(text, run.marks));
    applied++;
  }
  if (applied) view.dispatch(tr);
  return { applied, stale };
}
