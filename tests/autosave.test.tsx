import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/supabaseClient", async (orig) => {
  const real = await orig<typeof import("../src/lib/supabaseClient")>();
  return { ...real, transcribeImage: vi.fn(async () => "نص الصفحة الأولى") };
});
import App from "../src/App";
import { archive } from "../src/lib/archiveStore";
import { clearDraft, DRAFT_DELAY_MS, loadDraft, saveDraft } from "../src/lib/draftStore";

const urlBlobs = new Map<string, Blob>();
let n = 0;
beforeEach(async () => {
  vi.stubGlobal("Blob", NodeBlob);
  urlBlobs.clear();
  localStorage.clear();
  await archive.clear();
  await clearDraft();
  Object.defineProperty(window, "innerWidth", { value: 1366, configurable: true, writable: true });
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b) => {
    const u = `blob:t/${++n}`;
    urlBlobs.set(u, b);
    return u;
  };
  (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async (u: string) => ({ blob: async () => urlBlobs.get(u)! }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const editorText = () => document.querySelector(".ProseMirror")!.textContent ?? "";
const upload = async () => {
  const input = document.querySelector('input[accept=".pdf,.zip,image/*"]') as HTMLInputElement;
  await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } }); });
};
const doc = (text: string) => ({ type: "doc" as const, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

describe("automatic draft of the editor", () => {
  it("text that reached the editor survives a reload, with a notice", async () => {
    const first = render(<App />);
    await wait(100);
    await upload();
    await waitFor(() => expect(editorText()).toContain("نص الصفحة الأولى"));
    await wait(DRAFT_DELAY_MS + 400);
    expect(screen.getByText(/حُفظ تلقائياً/)).toBeTruthy();
    first.unmount();

    render(<App />);
    await waitFor(() => expect(editorText()).toContain("نص الصفحة الأولى"));
    expect(screen.getByText(/استُعيد نصك وحواشيك المحفوظان تلقائياً/)).toBeTruthy();
  });

  it("footnotes come back with the text", async () => {
    await saveDraft(doc("متن"), [{ id: "f1", category: "takhrij", index: 1, text: "حاشية", includeInPrint: true }]);
    render(<App />);
    await waitFor(() => expect(editorText()).toContain("متن"));
    expect(screen.getByRole("tab", { name: /الحواشي/ }).textContent).toContain("1");
  });

  it("a fresh start never overwrites a saved draft, and saves nothing when empty", async () => {
    render(<App />);
    await wait(DRAFT_DELAY_MS + 400);
    expect(await loadDraft()).toBeNull(); // empty app: nothing written

    cleanup();
    await saveDraft(doc("محفوظ سابقاً"), []);
    render(<App />);
    await waitFor(() => expect(editorText()).toContain("محفوظ سابقاً"));
    await wait(DRAFT_DELAY_MS + 400);
    expect(JSON.stringify((await loadDraft())!.document)).toContain("محفوظ سابقاً");
  });

  it("«بدء نص فارغ» asks first; on yes it empties the editor and the saved draft", async () => {
    await saveDraft(doc("سيُمسح"), []);
    render(<App />);
    await waitFor(() => expect(editorText()).toContain("سيُمسح"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByText("بدء نص فارغ"));
    expect(editorText()).toContain("سيُمسح"); // declined: nothing changes
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText("بدء نص فارغ"));
    await waitFor(() => expect(editorText()).toBe(""));
    await waitFor(async () => expect(await loadDraft()).toBeNull());
  });
});
