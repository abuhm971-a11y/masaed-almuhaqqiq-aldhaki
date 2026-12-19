import type { Editor } from "@tiptap/react";
import { ChevronDown, Loader2, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { footnoteIds } from "../ai/guards";
import { applyProposal, estimate, planCustom, planIndex, planRewrite, type Proposal } from "../ai/pipeline";
import { REWRITE_TASKS, TASKS, type RewriteTaskId } from "../ai/tasks";
import type { AssistScope } from "../lib/assistRuns";
import { Dropdown } from "./Dropdown";

const SCOPES: { value: AssistScope; label: string }[] = [
  { value: "auto", label: "المحدد أو الفقرة الحالية" },
  { value: "paragraph", label: "الفقرة الحالية" },
  { value: "all", label: "كل النص (على دفعات)" },
];

type Result =
  | { kind: "rewrite"; proposal: Proposal }
  | { kind: "index"; lines: string[] }
  | { kind: "custom"; text: string; selection: { from: number; to: number } | null }
  | null;

const nf = (n: number) => n.toLocaleString("ar-EG");
const clip = (s: string, n = 110) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** The assistant. It works on the text IN the editor: the selection, or the
 * paragraph the cursor is in, or — on request — the whole text in batches.
 * Results are proposals; nothing changes until "تطبيق", and a rewrite is
 * applied as one undo step that cannot touch footnote markers or formatting.
 * All of it runs through the provider-agnostic AI core (src/ai). */
export function AssistToolbar({ editor }: { editor: Editor | null }) {
  const [scope, setScope] = useState<AssistScope>("auto");
  const [busy, setBusy] = useState<{ label: string; done: number; total: number } | null>(null);
  const [result, setResult] = useState<Result>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [instruction, setInstruction] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const scopeLabel = SCOPES.find((s) => s.value === scope)!.label;
  // Cheap to show for a selection/paragraph; for "all" it would walk the whole book on every keystroke.
  const info =
    editor && scope !== "all"
      ? (() => {
          const e = estimate(editor, "hamzat", scope);
          return e.runs ? `${nf(e.chars)} حرفاً في ${nf(e.runs)} مقطعاً` : "لا نص في النطاق الحالي";
        })()
      : "يُقسَّم تلقائياً ويُرسَل على دفعات";

  const guarded = async (label: string, job: (signal: AbortSignal) => Promise<void>) => {
    if (!editor || busy) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setNotice(null);
    setResult(null);
    setBusy({ label, done: 0, total: 0 });
    try {
      await job(ctrl.signal);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "تعذّر التنفيذ");
    } finally {
      setBusy(null);
      abort.current = null;
    }
  };

  const runRewrite = (task: RewriteTaskId) => {
    if (!editor) return;
    const est = estimate(editor, task, scope);
    if (!est.runs) return setNotice("لا نص في النطاق المحدد");
    if (est.requests > 5 && !window.confirm(`سيُرسَل نحو ${nf(est.chars)} حرفاً في ${nf(est.requests)} طلباً. المتابعة؟`)) return;
    void guarded(TASKS[task].label, async (signal) => {
      const proposal = await planRewrite(editor, task, scope, {
        signal,
        onProgress: (done, total) => setBusy((b) => (b ? { ...b, done, total } : b)),
      });
      if (signal.aborted) return setNotice("أُلغيت العملية");
      setResult({ kind: "rewrite", proposal });
    });
  };

  const runIndex = () =>
    void guarded(TASKS.faharis.label, async (signal) => {
      const lines = await planIndex(editor!, scope, {
        signal,
        onProgress: (done, total) => setBusy((b) => (b ? { ...b, done, total } : b)),
      });
      setResult(lines.length ? { kind: "index", lines } : null);
      if (!lines.length) setNotice("لم يُستخرج شيء");
    });

  const runCustom = () => {
    const text = instruction.trim();
    if (!text || !editor) return;
    const { selection } = editor.state;
    void guarded("طلب حر", async () => {
      const out = await planCustom(editor, scope, text);
      setResult({ kind: "custom", text: out, selection: selection.empty ? null : { from: selection.from, to: selection.to } });
      setInstruction("");
    });
  };

  const apply = () => {
    if (result?.kind !== "rewrite" || !editor) return;
    const { applied, stale, blocked } = applyProposal(editor, result.proposal);
    setResult(null);
    setNotice(
      blocked ??
        `طُبّق على ${nf(applied)} مقطعاً${stale ? ` (تخطّى ${nf(stale)} تغيّر نصّها أثناء المعالجة)` : ""}. يمكن التراجع كله بـ Ctrl+Z.`
    );
  };

  const insertAtEnd = (lines: string[]) => {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContentAt(editor.state.doc.content.size, [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "فهرس" }] },
        ...lines.map((l) => ({ type: "paragraph", content: [{ type: "text", text: l }] })),
      ])
      .run();
    setResult(null);
    setNotice("أُدرج الفهرس في نهاية النص");
  };

  const insertAfterBlock = (text: string) => {
    if (!editor) return;
    const { $from } = editor.state.selection;
    editor
      .chain()
      .focus()
      .insertContentAt($from.after(), text.split(/\n{1,}/).filter(Boolean).map((l) => ({ type: "paragraph", content: [{ type: "text", text: l }] })))
      .run();
    setResult(null);
  };

  const canReplaceSelection = (r: Extract<Result, { kind: "custom" }>) =>
    !!editor && !!r.selection && footnoteIds(editor.state.doc.cut(r.selection.from, r.selection.to)).length === 0;

  const first =
    result?.kind === "rewrite"
      ? result.proposal.runs.findIndex((_, i) => result.proposal.results[i].text && result.proposal.results[i].text !== result.proposal.runs[i].text)
      : -1;

  return (
    <div className="flex flex-col gap-2 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-ink">مساعد المحقق</span>
        <div className="flex items-center gap-2 text-ink-soft">
          <span>النطاق:</span>
          <Dropdown
            label="نطاق عمل المساعد"
            options={SCOPES}
            value={scope}
            onSelect={(v) => setScope(v as AssistScope)}
            trigger={<><span className="whitespace-nowrap">{scopeLabel}</span><ChevronDown size={11} className="opacity-60" /></>}
            triggerClassName="border border-border bg-white/70 px-2 text-ink"
          />
        </div>
      </div>
      <p className="text-ink-soft">{info}</p>

      <div className="grid grid-cols-4 gap-1.5">
        {REWRITE_TASKS.map((id) => (
          <button
            key={id}
            onClick={() => runRewrite(id)}
            disabled={!!busy || !editor}
            className="whitespace-nowrap rounded-md border border-border bg-white/70 px-1 py-1.5 text-center text-ink hover:bg-white disabled:opacity-40"
          >
            {TASKS[id].label}
          </button>
        ))}
      </div>
      <button
        onClick={runIndex}
        disabled={!!busy || !editor}
        className="rounded-md border border-border bg-white/70 px-2 py-1.5 text-ink hover:bg-white disabled:opacity-40"
      >
        استخراج فهرس الأعلام والأماكن والمصطلحات
      </button>

      {busy && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-bronze-light/30 px-2 py-1.5 text-ink" role="status">
          <span className="flex items-center gap-1.5">
            <Loader2 size={13} className="animate-spin" />
            {busy.label}
            {busy.total > 0 && ` — ${nf(busy.done)} من ${nf(busy.total)}`}
          </span>
          <button onClick={() => abort.current?.abort()} className="flex items-center gap-1 text-red-700 hover:underline">
            <X size={12} /> إلغاء
          </button>
        </div>
      )}
      {notice && !busy && <p className="rounded-md bg-paper-dim px-2 py-1.5 text-ink" role="status">{notice}</p>}

      {result?.kind === "rewrite" && (
        <div className="rounded-md border border-border bg-white/70 p-2">
          <p className="font-semibold text-ink">
            {TASKS[result.proposal.task].label}: {nf(result.proposal.ok)} من {nf(result.proposal.total)} مقطعاً جاهز
            {result.proposal.cached > 0 && ` (${nf(result.proposal.cached)} من الذاكرة دون طلب)`}
          </p>
          {result.proposal.failed > 0 && (
            <p className="mt-1 text-red-700">
              تعذّر {nf(result.proposal.failed)} مقطعاً: {clip(result.proposal.firstError ?? "", 160)}
            </p>
          )}
          {first >= 0 && (
            <div className="mt-1.5 space-y-1 font-naskh text-[13px] leading-relaxed">
              <p className="text-ink-soft">قبل: {clip(result.proposal.runs[first].text)}</p>
              <p className="text-ink">بعد: {clip(result.proposal.results[first].text ?? "")}</p>
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <button onClick={apply} disabled={result.proposal.ok === 0} className="rounded-md bg-bronze px-3 py-1 text-white disabled:opacity-40">تطبيق</button>
            <button onClick={() => setResult(null)} className="rounded-md border border-border px-3 py-1 text-ink-soft hover:bg-paper-dim">تجاهل</button>
          </div>
        </div>
      )}

      {result?.kind === "index" && (
        <div className="rounded-md border border-border bg-white/70 p-2">
          <p className="font-semibold text-ink">{nf(result.lines.length)} مدخلاً</p>
          <ul className="mt-1 max-h-32 space-y-0.5 overflow-auto font-naskh text-[13px]">
            {result.lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
          <div className="mt-2 flex gap-2">
            <button onClick={() => insertAtEnd(result.lines)} className="rounded-md bg-bronze px-3 py-1 text-white">إدراج في نهاية النص</button>
            <button onClick={() => void navigator.clipboard?.writeText(result.lines.join("\n"))} className="rounded-md border border-border px-3 py-1 text-ink-soft hover:bg-paper-dim">نسخ</button>
            <button onClick={() => setResult(null)} className="rounded-md border border-border px-3 py-1 text-ink-soft hover:bg-paper-dim">إغلاق</button>
          </div>
        </div>
      )}

      {result?.kind === "custom" && (
        <div className="rounded-md border border-border bg-white/70 p-2">
          <p className="max-h-32 overflow-auto whitespace-pre-wrap font-naskh text-[13px] leading-relaxed text-ink">{result.text}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={() => insertAfterBlock(result.text)} className="rounded-md bg-bronze px-3 py-1 text-white">إدراج بعد الفقرة</button>
            {canReplaceSelection(result) && (
              <button
                onClick={() => { editor!.chain().focus().insertContentAt(result.selection!, result.text).run(); setResult(null); }}
                className="rounded-md border border-bronze px-3 py-1 text-ink hover:bg-paper-dim"
              >
                استبدال المحدد
              </button>
            )}
            <button onClick={() => void navigator.clipboard?.writeText(result.text)} className="rounded-md border border-border px-3 py-1 text-ink-soft hover:bg-paper-dim">نسخ</button>
            <button onClick={() => setResult(null)} className="rounded-md border border-border px-3 py-1 text-ink-soft hover:bg-paper-dim">إغلاق</button>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <input
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && runCustom()}
          placeholder="اطلب شيئاً عن النطاق المحدد (تلخيص، شرح، ترجمة…)"
          aria-label="طلب حر للمساعد"
          className="min-w-0 flex-1 rounded-md border border-border bg-white/80 px-2 py-1.5 text-ink outline-none placeholder:text-ink-soft/60"
        />
        <button
          onClick={runCustom}
          disabled={!!busy || !instruction.trim() || !editor}
          aria-label="إرسال الطلب"
          className="flex items-center gap-1 rounded-md bg-bronze px-3 py-1.5 text-white disabled:opacity-40"
        >
          <Send size={12} /> إرسال
        </button>
      </div>
    </div>
  );
}
