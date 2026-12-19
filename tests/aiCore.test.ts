// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { describe, expect, it, vi } from "vitest";
import { createResultCache } from "../src/ai/cache";
import { checkRewriteInvariants, footnoteIds, mergeIndexLines } from "../src/ai/guards";
import { applyProposal, estimate, isBusy, planCustom, planIndex, planRewrite } from "../src/ai/pipeline";
import { functionProvider } from "../src/ai/provider";
import { TASKS, REWRITE_TASKS } from "../src/ai/tasks";
import { FootnoteMark } from "../src/lib/footnoteExtension";

const make = (content: unknown) =>
  new Editor({
    extensions: [StarterKit.configure({ heading: { levels: [2] } }), TextAlign.configure({ types: ["paragraph", "heading"] }), FootnoteMark],
    content: content as never,
  });
const t = (text: string) => ({ type: "text", text });
const p = (...n: unknown[]) => ({ type: "paragraph", content: n });
const fn = (id: string, n: number) => ({ type: "footnoteMarker", attrs: { footnoteId: id, number: n } });
const doc = (...b: unknown[]) => ({ type: "doc", content: b });
const fix = (s: string) => s.split("⟦§⟧").map((x) => x.replace(/ا/g, "أ")).join("⟦§⟧");

describe("task registry", () => {
  it("every rewrite task is declared as such, and each task has a sane chunk size", () => {
    for (const id of REWRITE_TASKS) expect(TASKS[id].kind).toBe("rewrite");
    for (const spec of Object.values(TASKS)) expect(spec.maxChars).toBeGreaterThan(500);
  });
});

describe("planRewrite / applyProposal through a provider", () => {
  it("rewrites only the scope (selection) and leaves the rest of the book alone", async () => {
    const e = make(doc(p(t("ا الأولى")), p(t("ا الثانية")), p(t("ا الثالثة"))));
    e.commands.setTextSelection({ from: 11, to: 20 }); // inside paragraph 2
    const provider = functionProvider("t", (r) => fix(r.text));
    const proposal = await planRewrite(e, "hamzat", "auto", { provider, cache: createResultCache() });
    expect(proposal.total).toBe(1);
    expect(applyProposal(e, proposal).applied).toBe(1);
    const text = e.getText();
    expect(text).toContain("ا الأولى"); // untouched
    expect(text).toContain("ا الثالثة"); // untouched
  });

  it("never pays twice for the same text (cache) and says how many were reused", async () => {
    const e = make(doc(p(t("ا الأولى")), p(t("ب"))));
    const run = vi.fn((r: { text: string }) => fix(r.text));
    const provider = functionProvider("t", run);
    const cache = createResultCache();
    await planRewrite(e, "hamzat", "all", { provider, cache });
    const calls = run.mock.calls.length;
    const again = await planRewrite(e, "hamzat", "all", { provider, cache });
    expect(run.mock.calls.length).toBe(calls);
    expect(again.cached).toBe(again.total);
  });

  it("refuses to run two jobs on one editor at once", async () => {
    const e = make(doc(p(t("ا"))));
    let release!: (s: string) => void;
    const slow = functionProvider("slow", () => new Promise<string>((r) => (release = r)));
    const first = planRewrite(e, "hamzat", "all", { provider: slow, cache: createResultCache() });
    expect(isBusy(e)).toBe(true);
    await expect(planRewrite(e, "hamzat", "all", { provider: slow })).rejects.toThrow(/قيد التنفيذ/);
    release("أ");
    await first;
    expect(isBusy(e)).toBe(false);
  });

  it("the lock is released even when the provider fails, and failures are reported", async () => {
    const e = make(doc(p(t("ا"))));
    const bad = functionProvider("bad", () => { throw new Error("503 high demand"); });
    const proposal = await planRewrite(e, "hamzat", "all", { provider: bad, cache: createResultCache() });
    expect(proposal.ok).toBe(0);
    expect(proposal.firstError).toMatch(/503/);
    expect(isBusy(e)).toBe(false);
  });

  it("estimate reports runs, characters and requests before anything is sent", () => {
    const e = make(doc(p(t("ا".repeat(1000))), p(t("ب".repeat(1000))), p(t("ج".repeat(1000)))));
    expect(estimate(e, "hamzat", "all")).toEqual({ runs: 3, chars: 3000, requests: 1 });
    expect(estimate(e, "tashkeel", "all").requests).toBe(2);
  });
});

describe("invariants", () => {
  it("a change that would delete a footnote marker is blocked before it is applied", () => {
    const e = make(doc(p(t("قبل"), fn("a", 1), t("بعد"))));
    const size = e.state.doc.content.size;
    const proposal = { task: "hamzat" as const, scope: "all" as const, total: 1, ok: 1, failed: 0, cached: 0, firstError: null,
      runs: [{ from: 1, to: size - 1, text: e.state.doc.textBetween(1, size - 1), marks: [] }],
      results: [{ text: "نص جديد", error: null }] };
    const out = applyProposal(e, proposal);
    expect(out.blocked).toMatch(/الحواشي/);
    expect(footnoteIds(e.state.doc)).toEqual(["a"]);
  });
  it("checkRewriteInvariants accepts a pure text change", () => {
    const a = make(doc(p(t("ا"), fn("a", 1))));
    const b = make(doc(p(t("أ"), fn("a", 1))));
    expect(checkRewriteInvariants(a.state.doc, b.state.doc)).toBeNull();
  });
});

describe("index and custom requests", () => {
  it("merges chunked indexes: strips bullets, drops duplicates (ignoring diacritics), sorts in Arabic", () => {
    expect(mergeIndexLines(["- مكة\n- أحمد", "1. مَكّة\n• بغداد\n\n"])).toEqual(["أحمد", "بغداد", "مكة"]);
  });
  it("planIndex works across chunks and never changes the document", async () => {
    const e = make(doc(p(t("ذهب أحمد إلى مكة")), p(t("ثم إلى بغداد"))));
    const before = JSON.stringify(e.getJSON());
    const idx = await planIndex(e, "all", { provider: functionProvider("t", () => "- مكة\n- أحمد\n- بغداد") });
    expect(idx).toEqual(["أحمد", "بغداد", "مكة"]);
    expect(JSON.stringify(e.getJSON())).toBe(before);
  });
  it("custom requests go with the instruction, and over-long scopes are refused up front", async () => {
    const e = make(doc(p(t("نص قصير"))));
    const seen: unknown[] = [];
    const out = await planCustom(e, "all", "لخّص", { provider: functionProvider("t", (r) => (seen.push(r), "ملخص")) });
    expect(out).toBe("ملخص");
    expect(seen[0]).toMatchObject({ task: "custom", instruction: "لخّص", text: "نص قصير" });
    const big = make(doc(p(t("ا".repeat(7000)))));
    await expect(planCustom(big, "all", "لخّص", { provider: functionProvider("t", () => "x") })).rejects.toThrow(/أقصر/);
  });
});

describe("result cache", () => {
  it("is an LRU bounded by size: the least recently used entry goes first", () => {
    const c = createResultCache(60);
    c.set("a", "x".repeat(20));
    c.set("b", "x".repeat(20));
    c.get("a");
    c.set("c", "x".repeat(30));
    expect(c.get("b")).toBeUndefined();
    expect(c.get("a")).toBeDefined();
  });
});
