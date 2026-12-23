import { describe, expect, it } from "vitest";
import { panelMaxWidths, presetOf, presetWidth, PANEL_STRIP } from "../src/lib/layout";
import { assembleApproved, buildMergePreview } from "../src/lib/pageOrder";
import type { RegisteredCopy } from "../src/types";

describe("panel widths: the text keeps its share, nobody is squeezed unevenly", () => {
  const open = (width: number) => ({ state: "expanded" as const, width });
  it("two open panels split what the editor leaves, never more than they asked for", () => {
    const m = panelMaxWidths(800, 360, open(340), open(340));
    expect(m.a + m.b).toBeLessThanOrEqual(800 - 360 - 72);
    expect(m.a).toBe(m.b);
  });
  it("a collapsed neighbour costs only its strip, so the open panel gets the room", () => {
    const m = panelMaxWidths(800, 360, open(340), { state: "collapsed", width: 340 });
    expect(m.a).toBe(800 - 360 - 72 - PANEL_STRIP);
  });
  it("a hidden neighbour costs nothing", () => {
    expect(panelMaxWidths(800, 360, open(340), { state: "hidden", width: 340 }).a).toBe(800 - 360 - 72);
  });
  it("a small panel leaves the rest to the big one", () => {
    const m = panelMaxWidths(1000, 360, open(200), open(560));
    expect(m.a).toBe(Math.floor(1000 - 360 - 72 - Math.min(560, (1000 - 360 - 72) / 2)));
    expect(m.b).toBe(1000 - 360 - 72 - 200);
  });
  it("never collapses below a usable floor, even on a tiny screen", () => {
    expect(panelMaxWidths(400, 360, open(340), open(340)).a).toBeGreaterThanOrEqual(160);
  });
});

describe("width presets", () => {
  it("narrow < normal < wide, wide follows the screen within limits", () => {
    expect(presetWidth("narrow", 1366)).toBeLessThan(presetWidth("normal", 1366));
    expect(presetWidth("normal", 1366)).toBeLessThan(presetWidth("wide", 1366));
    expect(presetWidth("wide", 3000, 640)).toBe(640);
    expect(presetWidth("wide", 600, 640)).toBe(420);
  });
  it("presetOf names the closest preset (what the menu shows as active)", () => {
    expect(presetOf(250, 1366)).toBe("narrow");
    expect(presetOf(340, 1366)).toBe("normal");
    expect(presetOf(600, 1366)).toBe("wide");
  });
});

describe("a copy whose text is already in the editor", () => {
  const c = (id: string, over: Partial<RegisteredCopy>): RegisteredCopy => ({
    id, side: "manuscript", label: id, orderKey: 1, status: "not_transcribed", transcript: "", ...over,
  });
  it("is neither a gap nor merged a second time", () => {
    const copies = [c("a", { inEditor: true }), c("b", { orderKey: 2, status: "approved", transcript: "نص ب" }), c("c", { orderKey: 3 })];
    const rows = buildMergePreview(copies);
    expect(rows.map((r) => r.isGap)).toEqual([false, false, true]);
    expect(rows[0].inEditor).toBe(true);
    expect(assembleApproved(copies)).toBe("نص ب");
  });
});
