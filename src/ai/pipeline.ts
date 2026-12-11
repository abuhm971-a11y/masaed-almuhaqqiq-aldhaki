import type { Editor } from "@tiptap/core";
import {
  applyRuns as applyToEditor,
  chunkRuns,
  collectRuns,
  processRuns,
  scopeRange,
  type AssistScope,
  type ResultCache,
  type Run,
  type RunResult,
} from "../lib/assistRuns";
import { sharedCache } from "./cache";
import { checkRewriteInvariants, mergeIndexLines } from "./guards";
import { getProvider, type AiProvider } from "./provider";
import { TASKS, type RewriteTaskId } from "./tasks";

/** What a rewrite job found out, before anything touches the text. */
export type Proposal = {
  task: RewriteTaskId;
  scope: AssistScope;
  runs: Run[];
  results: RunResult[];
  total: number;
  ok: number;
  failed: number;
  cached: number;
  firstError: string | null;
};

type Hooks = { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; cache?: ResultCache; provider?: AiProvider };

// One job per editor at a time: two overlapping jobs would race on the same
// positions and could overwrite each other.
const busy = new WeakSet<Editor>();
export const isBusy = (editor: Editor) => busy.has(editor);

async function exclusive<T>(editor: Editor, job: () => Promise<T>): Promise<T> {
  if (busy.has(editor)) throw new Error("هناك عملية للمساعد قيد التنفيذ، انتظر انتهاءها أو ألغِها");
  busy.add(editor);
  try {
    return await job();
  } finally {
    busy.delete(editor);
  }
}

/** Size of a job before running it, so large ones can ask first. */
export function estimate(editor: Editor, task: RewriteTaskId, scope: AssistScope) {
  const { from, to } = scopeRange(editor, scope);
  const runs = collectRuns(editor.state.doc, from, to);
  const chars = runs.reduce((n, r) => n + r.text.length, 0);
  return { runs: runs.length, chars, requests: chunkRuns(runs, TASKS[task].maxChars).length };
}

/** Plans a rewrite: collects the runs of the scope, gets (validated,
 * cached) replacements, applies nothing. */
export function planRewrite(editor: Editor, task: RewriteTaskId, scope: AssistScope, hooks: Hooks = {}): Promise<Proposal> {
  return exclusive(editor, async () => {
    const provider = hooks.provider ?? getProvider();
    const { from, to } = scopeRange(editor, scope);
    const runs = collectRuns(editor.state.doc, from, to);
    const results = await processRuns(runs, task, (text) => provider.run({ task, text }), {
      maxChars: TASKS[task].maxChars,
      signal: hooks.signal,
      onProgress: hooks.onProgress,
      cache: hooks.cache ?? sharedCache,
    });
    const ok = results.filter((r) => r.text !== null).length;
    return {
      task, scope, runs, results,
      total: runs.length, ok, failed: runs.length - ok,
      cached: results.filter((r) => r.cached).length,
      firstError: results.find((r) => r.error)?.error ?? null,
    };
  });
}

/** Applies a proposal in one undo step — after proving on a trial copy of
 * the document that footnotes and structure survive. */
export function applyProposal(editor: Editor, proposal: Proposal): { applied: number; stale: number; blocked: string | null } {
  // Trial: same operation on a scratch transaction, never dispatched.
  const { state } = editor;
  let tr = state.tr;
  for (let i = proposal.runs.length - 1; i >= 0; i--) {
    const text = proposal.results[i]?.text;
    const run = proposal.runs[i];
    if (text == null || text === run.text) continue;
    if (state.doc.textBetween(run.from, run.to) !== run.text) continue;
    tr = tr.replaceWith(run.from, run.to, state.schema.text(text, run.marks));
  }
  const reason = checkRewriteInvariants(state.doc, tr.doc);
  if (reason) return { applied: 0, stale: 0, blocked: reason };
  return { ...applyToEditor(editor, proposal.runs, proposal.results), blocked: null };
}

/** Index extraction over a scope: chunk by chunk, merged and sorted by code. */
export function planIndex(editor: Editor, scope: AssistScope, hooks: Hooks = {}): Promise<string[]> {
  return exclusive(editor, async () => {
    const provider = hooks.provider ?? getProvider();
    const { from, to } = scopeRange(editor, scope);
    const text = editor.state.doc.textBetween(from, to, "\n");
    if (!text.trim()) return [];
    const parts: string[] = [];
    const chunks = chunkRuns(
      text.split(/\n+/).map((t) => ({ from: 0, to: 0, text: t, marks: [] as never[] })).filter((r) => r.text.trim()),
      TASKS.faharis.maxChars
    );
    let done = 0;
    for (const chunk of chunks) {
      if (hooks.signal?.aborted) break;
      parts.push(await provider.run({ task: "faharis", text: chunk.map((r) => r.text).join("\n") }));
      hooks.onProgress?.(++done, chunks.length);
    }
    return mergeIndexLines(parts);
  });
}

/** Free-form request about a scope (kept small: one request). */
export function planCustom(editor: Editor, scope: AssistScope, instruction: string, hooks: Hooks = {}): Promise<string> {
  return exclusive(editor, async () => {
    const provider = hooks.provider ?? getProvider();
    const { from, to } = scopeRange(editor, scope);
    const text = editor.state.doc.textBetween(from, to, "\n");
    if (!text.trim()) throw new Error("لا نص في النطاق المحدد");
    if (text.length > TASKS.custom.maxChars) throw new Error("النص المحدد طويل لطلب حر؛ حدّد مقطعاً أقصر");
    return (await provider.run({ task: "custom", text, instruction })).trim();
  });
}
