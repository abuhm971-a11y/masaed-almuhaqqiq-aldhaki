import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Blob as NodeBlob } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/supabaseClient", async (orig) => {
  const real = await orig<typeof import("../src/lib/supabaseClient")>();
  return {
    ...real,
    transcribeImage: vi.fn(async (f: File) => (f.name.startsWith("b") ? "نص النسخة الثانية" : "نص النسخة الأولى")),
  };
});
import App from "../src/App";
import { archive } from "../src/lib/archiveStore";

const urlBlobs = new Map<string, Blob>();
let n = 0;
const setWidth = (w: number) => Object.defineProperty(window, "innerWidth", { value: w, configurable: true, writable: true });

beforeEach(async () => {
  vi.stubGlobal("Blob", NodeBlob);
  urlBlobs.clear();
  localStorage.clear();
  await archive.clear();
  setWidth(1366);
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b) => {
    const u = `blob:t/${++n}`;
    urlBlobs.set(u, b);
    return u;
  };
  (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async (u: string) => ({ blob: async () => urlBlobs.get(u)! }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const tick = (ms = 80) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const upload = async (name: string) => {
  const input = document.querySelector('input[accept=".pdf,.zip,image/*"]') as HTMLInputElement;
  const file = new File(["x"], name, { type: "image/png" });
  await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
};
const editorText = () => document.querySelector(".ProseMirror")!.textContent ?? "";
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

describe("first copy goes straight into the editor", () => {
  it("its transcript lands in the editor, not in a box under the image", async () => {
    render(<App />);
    await tick();
    await upload("a.png");
    await waitFor(() => expect(editorText()).toContain("نص النسخة الأولى"));
    expect(screen.queryByDisplayValue("نص النسخة الأولى")).toBeNull();
    expect(screen.getByText(/أُدرج نص هذه الصفحة في المحرر/)).toBeTruthy();
  });

  it("the next copies stay in the box under the image and do not touch the editor", async () => {
    render(<App />);
    await tick();
    await upload("a.png");
    await waitFor(() => expect(editorText()).toContain("نص النسخة الأولى"));
    fireEvent.click(screen.getAllByText("نسخة جديدة")[0]);
    await upload("b.png");
    await waitFor(() => expect(screen.getByDisplayValue("نص النسخة الثانية")).toBeTruthy());
    expect(editorText()).not.toContain("نص النسخة الثانية");
  });

  it("the researcher can send even the first copy to the box instead", async () => {
    render(<App />);
    await tick();
    fireEvent.click(screen.getAllByRole("button", { name: "وجهة التفريغ" })[0]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /إلى الصندوق/ }));
    await upload("a.png");
    await waitFor(() => expect(screen.getByDisplayValue("نص النسخة الأولى")).toBeTruthy());
    expect(editorText()).not.toContain("نص النسخة الأولى");
  });

  it("re-transcribing a copy already in the editor asks first, and declining inserts nothing", async () => {
    render(<App />);
    await tick();
    await upload("a.png");
    await waitFor(() => expect(editorText()).toContain("نص النسخة الأولى"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getAllByText("تفريغ")[0].closest("button")!);
    await tick(200);
    expect(confirm).toHaveBeenCalled();
    expect(count(editorText(), "نص النسخة الأولى")).toBe(1);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getAllByText("تفريغ")[0].closest("button")!);
    await waitFor(() => expect(count(editorText(), "نص النسخة الأولى")).toBe(2));
  });
});

describe("collation against the editor text", () => {
  it("the compare tool offers «نص المحرر» and shows the differences with a witness from the box", async () => {
    render(<App />);
    await tick();
    await upload("a.png");
    await waitFor(() => expect(editorText()).toContain("نص النسخة الأولى"));
    fireEvent.click(screen.getAllByText("نسخة جديدة")[0]);
    await upload("b.png");
    await waitFor(() => expect(screen.getByDisplayValue("نص النسخة الثانية")).toBeTruthy());

    const a = screen.getByLabelText("النسخة الأولى للمقابلة") as HTMLSelectElement;
    const b = screen.getByLabelText("النسخة المقابِلة") as HTMLSelectElement;
    expect(Array.from(a.options).some((o) => o.textContent === "نص المحرر")).toBe(true);
    fireEvent.change(a, { target: { value: "__editor__" } });
    const witness = Array.from(b.options).find((o) => /ب/.test(o.textContent ?? ""))!;
    fireEvent.change(b, { target: { value: witness.value } });
    expect(screen.getAllByText("＋حاشية").length).toBeGreaterThan(0);
  });

  it("the merge list shows an in-editor copy as such and never merges it again", async () => {
    render(<App />);
    await tick();
    await upload("a.png");
    await waitFor(() => expect(editorText()).toContain("نص النسخة الأولى"));
    fireEvent.click(screen.getByRole("tab", { name: /الدمج/ }));
    fireEvent.click(screen.getByText("دمج الصفحات المعتمدة ومعاينتها"));
    expect(screen.getByText("✓ في المحرر")).toBeTruthy();
    expect((screen.getByText("تأكيد الدمج وإدراجه في النص") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("side-panel layout", () => {
  it("on a wide screen both panels start open", async () => {
    render(<App />);
    await tick();
    expect(screen.queryByTitle("فتح لوح المطبوعة")).toBeNull();
    expect(screen.queryByTitle("فتح لوح المخطوط")).toBeNull();
  });

  it("on a narrow screen the printed panel starts as a strip, and opening it folds the other (no squeeze)", async () => {
    setWidth(1024);
    render(<App />);
    await tick();
    expect(screen.getByTitle("فتح لوح المطبوعة")).toBeTruthy();
    expect(screen.queryByTitle("فتح لوح المخطوط")).toBeNull();
    fireEvent.click(screen.getByTitle("فتح لوح المطبوعة"));
    expect(screen.getByTitle("فتح لوح المخطوط")).toBeTruthy();
    expect(screen.queryByTitle("فتح لوح المطبوعة")).toBeNull();
  });

  it("the width menu shows the active size and changes it on demand", async () => {
    render(<App />);
    await tick();
    const open = () => fireEvent.click(screen.getAllByRole("button", { name: "عرض اللوح" })[0]);
    open();
    expect(screen.getByRole("menuitemradio", { name: "عادي" }).getAttribute("aria-checked")).toBe("true"); // the default
    fireEvent.click(screen.getByRole("menuitemradio", { name: "واسع" }));
    open();
    expect(screen.getByRole("menuitemradio", { name: "واسع" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemradio", { name: "عادي" }).getAttribute("aria-checked")).toBe("false");
  });
});
