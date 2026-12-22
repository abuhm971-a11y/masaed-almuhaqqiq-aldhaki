import { useMemo, useState } from "react";
import { diffWords, groupDiffOps } from "../lib/diff";
import type { FootnoteCategoryKey, RegisteredCopy } from "../types";

const EDITOR_KEY = "__editor__";

/** The core "فروق النسخ" (variant-copy collation) tool: pick any two texts —
 * the main editor's text (the base text being edited) and/or any copy kept
 * in the boxes — see a word-level diff, and turn each difference into a
 * tagged "فروق النسخ" footnote with one tap. The editor text is read when you
 * choose it (and again on "تحديث نص المحرر"), never on every keystroke. */
export function CompareCopiesPanel({
  copies,
  onInsertFootnote,
  editorText,
}: {
  copies: RegisteredCopy[];
  onInsertFootnote: (categoryKey: FootnoteCategoryKey, presetText: string) => void;
  /** Plain text of the main editor; enables the "نص المحرر" choice. */
  editorText?: () => string;
}) {
  const [keyA, setKeyA] = useState("");
  const [keyB, setKeyB] = useState("");
  const [snapshot, setSnapshot] = useState("");

  const sideLabel = (s: "manuscript" | "printed") => (s === "manuscript" ? "المخطوط" : "المطبوعة");
  const optionLabel = (t: RegisteredCopy) => `${sideLabel(t.side)} – ${t.label}`;
  const compositeKey = (t: { side: string; id: string }) => `${t.side}-${t.id}`;

  const withText = copies.filter((c) => c.transcript);
  const find = (key: string) => withText.find((t) => compositeKey(t) === key);

  const textOf = (key: string): string | undefined =>
    key === EDITOR_KEY ? snapshot : find(key)?.transcript;
  const labelOf = (key: string): string => (key === EDITOR_KEY ? "المحرر" : find(key)?.label ?? "");

  const textA = keyA ? textOf(keyA) : undefined;
  const textB = keyB ? textOf(keyB) : undefined;
  const usesEditor = keyA === EDITOR_KEY || keyB === EDITOR_KEY;

  const groups = useMemo(() => {
    if (!textA || !textB) return null;
    return groupDiffOps(diffWords(textA, textB));
  }, [textA, textB]);

  const choose = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (e.target.value === EDITOR_KEY && editorText) setSnapshot(editorText());
    set(e.target.value);
  };

  const options = (
    <>
      <option value="">— اختر نسخة —</option>
      {editorText && <option value={EDITOR_KEY}>نص المحرر</option>}
      {withText.map((t) => (
        <option key={compositeKey(t)} value={compositeKey(t)}>
          {optionLabel(t)}
        </option>
      ))}
    </>
  );

  return (
    <div className="border-t border-border bg-paper-dim/50 px-3 py-2">
      <div className="mb-2 grid grid-cols-[3rem_1fr] items-center gap-x-2 gap-y-1.5 text-xs">
        <span className="col-span-2 font-semibold text-ink-soft">مقابلة النسخ:</span>
        <span className="text-ink-soft">الأولى</span>
        <select
          value={keyA}
          onChange={choose(setKeyA)}
          aria-label="النسخة الأولى للمقابلة"
          className="w-full min-w-0 rounded-md border border-border bg-white/70 px-1.5 py-1 text-ink"
        >
          {options}
        </select>
        <span className="text-ink-soft">مقابل</span>
        <select
          value={keyB}
          onChange={choose(setKeyB)}
          aria-label="النسخة المقابِلة"
          className="w-full min-w-0 rounded-md border border-border bg-white/70 px-1.5 py-1 text-ink"
        >
          {options}
        </select>
        {usesEditor && editorText && (
          <button
            onClick={() => setSnapshot(editorText())}
            className="col-span-2 justify-self-start rounded-md border border-border bg-white/70 px-2 py-1 text-ink hover:bg-white"
          >
            تحديث نص المحرر (إن عدّلته بعد الاختيار)
          </button>
        )}
      </div>

      {withText.length === 0 && !editorText && (
        <p className="text-xs text-ink-soft">
          استورد صورًا في لوح المخطوط أو المطبوعة أولًا حتى تُفرَّغ نصيًا وتظهر هنا للمقابلة.
        </p>
      )}
      {withText.length === 0 && editorText && (
        <p className="text-xs text-ink-soft">
          فرِّغ نسخة أخرى إلى الصندوق (من قائمة «وجهة التفريغ» في لوحها) لتقابلها بنص المحرر.
        </p>
      )}

      {groups && (
        <div dir="rtl" className="rounded-md border border-border bg-white/70 p-2 font-naskh text-sm leading-relaxed">
          {groups.map((g, i) =>
            g.equal !== undefined ? (
              <span key={i} className="text-ink">{g.equal}</span>
            ) : (
              <span key={i} className="mx-0.5 inline-flex items-center gap-1 rounded bg-bronze-light/40 px-1">
                {g.removed && (
                  <span className="text-red-700 line-through">{g.removed}</span>
                )}
                {g.added && <span className="text-marginalia">{g.added}</span>}
                <button
                  onClick={() =>
                    onInsertFootnote(
                      "furuq",
                      `في نسخة (${labelOf(keyB)}): ${g.added || "سقط"}${g.removed ? ` بدل (${g.removed})` : ""}`
                    )
                  }
                  title="تحويل هذا الفرق إلى حاشية فروق نسخ عند موضع المؤشر"
                  className="rounded-full bg-bronze px-1.5 text-[10px] text-white hover:bg-bronze/90"
                >
                  ＋حاشية
                </button>
              </span>
            )
          )}
        </div>
      )}
    </div>
  );
}
