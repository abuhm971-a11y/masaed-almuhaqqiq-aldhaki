// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { describe, expect, it } from "vitest";
import {
  applyRuns, chunkRuns, collectRuns, joinBatch, keepEdgeSpace, processRuns, scopeRange, splitBatch, validateRewrite, type Run,
} from "../src/lib/assistRuns";
import { FootnoteMark } from "../src/lib/footnoteExtension";

const make = (content: unknown) =>
  new Editor({
    extensions: [StarterKit.configure({ heading: { levels: [2] } }), TextAlign.configure({ types: ["paragraph", "heading"] }), FootnoteMark],
    content: content as never,
  });
const p = (...nodes: unknown[]) => ({ type: "paragraph", content: nodes });
const t = (text: string, marks?: string[]) => ({ type: "text", text, ...(marks ? { marks: marks.map((type) => ({ type })) } : {}) });
const fn = (id: string, n: number) => ({ type: "footnoteMarker", attrs: { footnoteId: id, number: n } });
const doc = (...blocks: unknown[]) => ({ type: "doc", content: blocks });
const fullRange = (e: Editor) => ({ from: 0, to: e.state.doc.content.size });

describe("collectRuns", () => {
  it("splits at footnote markers and at formatting changes, per block", () => {
    const e = make(doc(p(t("قبل"), fn("a", 1), t("بعد "), t("غليظ", ["bold"]), t(" نهاية")), p(t("فقرة ثانية"))));
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    expect(runs.map((r) => r.text)).toEqual(["قبل", "بعد ", "غليظ", " نهاية", "فقرة ثانية"]);
    expect(runs[2].marks.map((m) => m.type.name)).toEqual(["bold"]);
  });
  it("ignores whitespace-only runs", () => {
    const e = make(doc(p(t("   "), fn("a", 1), t("نص"))));
    expect(collectRuns(e.state.doc, 0, e.state.doc.content.size).map((r) => r.text)).toEqual(["نص"]);
  });
  it("respects the range (a selection inside a text node)", () => {
    const e = make(doc(p(t("0123456789"))));
    const runs = collectRuns(e.state.doc, 3, 7);
    expect(runs).toHaveLength(1);
    expect(runs[0].text).toBe("2345"); // positions are offset by the paragraph start
  });
});

describe("scopeRange", () => {
  it("auto = selection when present, else the current paragraph; all = whole doc", () => {
    const e = make(doc(p(t("الأولى")), p(t("الثانية طويلة"))));
    e.commands.setTextSelection(10); // inside the 2nd paragraph
    const para = scopeRange(e, "auto");
    expect(e.state.doc.textBetween(para.from, para.to)).toBe("الثانية طويلة");
    e.commands.setTextSelection({ from: 11, to: 14 });
    expect(scopeRange(e, "auto")).toEqual({ from: 11, to: 14 });
    expect(scopeRange(e, "all")).toEqual(fullRange(e));
  });
});

describe("batching", () => {
  const run = (text: string, i = 0): Run => ({ from: i, to: i + text.length, text, marks: [] });
  it("chunks by size and never splits a run", () => {
    const rs = [run("a".repeat(1000)), run("b".repeat(1000)), run("c".repeat(1000)), run("d".repeat(5000))];
    expect(chunkRuns(rs, 2500).map((b) => b.length)).toEqual([2, 1, 1]);
  });
  it("join/split round-trips, and a lost separator is detected", () => {
    const parts = ["الأول", "الثاني", "الثالث"];
    expect(splitBatch(joinBatch(parts), 3)).toEqual(parts);
    expect(splitBatch("نص بلا فواصل", 3)).toBeNull();
    expect(splitBatch("وحيد", 1)).toEqual(["وحيد"]);
  });
});

describe("validateRewrite", () => {
  it("tashkeel must keep every word; only diacritics may change", () => {
    expect(validateRewrite("tashkeel", "قال الشيخ", "قَالَ الشَّيْخُ")).toBeNull();
    expect(validateRewrite("tashkeel", "قال الشيخ", "قَالَ الإمامُ")).toMatch(/كلمات/);
  });
  it("rejects empty and absurd-length replies", () => {
    expect(validateRewrite("tasheeh", "نص", " ")).toMatch(/فارغ/);
    expect(validateRewrite("tasheeh", "نص قصير جداً هنا", "هذا شرح طويل جداً ".repeat(30))).toMatch(/طول/);
  });
});

describe("processRuns + applyRuns on a real editor", () => {
  const upper = (text: string) => text.split("⟦§⟧").map((s) => s.replace(/ا/g, "أ")).join("⟦§⟧");

  it("rewrites text in place and leaves footnote markers, bold and headings untouched", async () => {
    const e = make(doc(
      { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [t("باب ا")] },
      p(t("قال ا"), fn("a", 1), t(" كلام ", ["bold"]), t("اخر ا"), fn("b", 2)),
    ));
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    const results = await processRuns(runs, "hamzat", async (txt) => upper(txt));
    expect(results.every((r) => r.error === null)).toBe(true);
    const { applied, stale } = applyRuns(e, runs, results);
    expect(applied).toBe(4);
    expect(stale).toBe(0);
    const json = JSON.stringify(e.getJSON());
    expect(json).toContain("بأب أ");
    expect(json).toContain('"footnoteId":"a"');
    expect(json).toContain('"footnoteId":"b"');
    expect(json).toContain('"textAlign":"center"');
    expect(json).toMatch(/"marks":\[\{"type":"bold"\}\],"text":" كلأم "/);
    expect(e.getText()).toContain("قأل أ");
  });

  it("keeps the spaces at run edges so neighbouring words never glue together", async () => {
    const e = make(doc(p(t("قال "), fn("a", 1), t(" كلام ", ["bold"]), t(" آخر"))));
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    const results = await processRuns(runs, "tasheeh", async (txt) => txt.split("⟦§⟧").map((x) => x.trim()).join("\n⟦§⟧\n"));
    applyRuns(e, runs, results);
    const texts = (e.getJSON().content![0].content as { text?: string }[]).filter((n) => n.text).map((n) => n.text);
    expect(texts).toEqual(["قال ", " كلام ", " آخر"]);
  });
  it("keepEdgeSpace restores exactly the original edge whitespace", () => {
    expect(keepEdgeSpace("  نص\n", "نص")).toBe("  نص\n");
    expect(keepEdgeSpace("نص", " نص ")).toBe("نص");
  });

  it("is one undo step", async () => {
    const e = make(doc(p(t("ا")), p(t("ا ب")), p(t("ا ج"))));
    const before = JSON.stringify(e.getJSON());
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    const results = await processRuns(runs, "hamzat", async (txt) => upper(txt));
    applyRuns(e, runs, results);
    expect(JSON.stringify(e.getJSON())).not.toBe(before);
    e.commands.undo();
    expect(JSON.stringify(e.getJSON())).toBe(before);
  });

  it("falls back run by run when the model drops the separators", async () => {
    const e = make(doc(p(t("ا")), p(t("ب ا"))));
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    let calls = 0;
    const results = await processRuns(runs, "hamzat", async (txt) => {
      calls++;
      return txt.includes("⟦§⟧") ? "ردّ بلا فواصل" : txt.replace(/ا/g, "أ");
    });
    expect(calls).toBe(3); // 1 batch + 2 singles
    expect(results.map((r) => r.text)).toEqual(["أ", "ب أ"]);
  });

  it("one failing batch does not lose the others", async () => {
    const e = make(doc(p(t("ا".repeat(20))), p(t("ب".repeat(20)))));
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    const results = await processRuns(runs, "hamzat", async (txt) => {
      if (txt.startsWith("ب")) throw new Error("503");
      return txt.replace(/ا/g, "أ");
    }, { maxChars: 20 });
    expect(results[0].text).toBe("أ".repeat(20));
    expect(results[1]).toEqual({ text: null, error: "503" });
    expect(applyRuns(e, runs, results).applied).toBe(1);
  });

  it("skips a run whose text changed while the job ran (stale), applies the rest", async () => {
    const e = make(doc(p(t("ا اول")), p(t("ا ثان"))));
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    const results = await processRuns(runs, "hamzat", async (txt) => txt.replace(/ا/g, "أ"));
    e.commands.setTextSelection({ from: 1, to: 2 });
    e.commands.insertContent("ز"); // the user edits the first paragraph meanwhile
    const { applied, stale } = applyRuns(e, runs, results);
    expect({ applied, stale }).toEqual({ applied: 1, stale: 1 });
  });

  it("reports progress and honours cancellation", async () => {
    const e = make(doc(...Array.from({ length: 6 }, (_, i) => p(t(`فقرة ${i} ا`)))));
    const runs = collectRuns(e.state.doc, 0, e.state.doc.content.size);
    const seen: number[] = [];
    const ctrl = new AbortController();
    await processRuns(runs, "hamzat", async (txt) => txt.replace(/ا/g, "أ"), {
      maxChars: 12, concurrency: 1, signal: ctrl.signal,
      onProgress: (d) => { seen.push(d); if (d >= 2) ctrl.abort(); },
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toBeLessThan(runs.length);
  });
});
