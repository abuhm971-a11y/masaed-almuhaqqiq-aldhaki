import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { clearDraft, loadDraft, saveDraft } from "../src/lib/draftStore";
import type { FootnoteEntry } from "../src/types";

const DB = "test-draft";
const doc = (text: string) => ({ type: "doc" as const, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const note: FootnoteEntry = { id: "f1", category: "takhrij", index: 1, text: "أخرجه البخاري.", includeInPrint: true };

beforeEach(async () => { await clearDraft(DB); });

describe("draft store", () => {
  it("round-trips the text and the footnotes", async () => {
    const at = await saveDraft(doc("بسم الله"), [note], DB);
    const d = (await loadDraft(DB))!;
    expect(d.document.content?.[0]).toMatchObject({ type: "paragraph" });
    expect(JSON.stringify(d.document)).toContain("بسم الله");
    expect(d.footnotes).toEqual([note]);
    expect(d.savedAt).toBe(at);
  });
  it("a new save replaces the previous one", async () => {
    await saveDraft(doc("قديم"), [], DB);
    await saveDraft(doc("جديد"), [], DB);
    expect(JSON.stringify((await loadDraft(DB))!.document)).toContain("جديد");
  });
  it("no draft, or a cleared one, loads as null", async () => {
    expect(await loadDraft(DB)).toBeNull();
    await saveDraft(doc("x"), [], DB);
    await clearDraft(DB);
    expect(await loadDraft(DB)).toBeNull();
  });
  it("a damaged stored value is ignored instead of throwing", async () => {
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("draft");
      r.onsuccess = () => res(r.result);
    });
    await new Promise<void>((res) => {
      const tx = db.transaction("draft", "readwrite");
      tx.objectStore("draft").put({ json: "{not json", savedAt: 1 }, "current");
      tx.oncomplete = () => res();
    });
    db.close();
    expect(await loadDraft(DB)).toBeNull();
  });
});
