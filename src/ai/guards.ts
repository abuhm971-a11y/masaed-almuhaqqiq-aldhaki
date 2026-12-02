import type { Node as PMNode } from "@tiptap/pm/model";

/** Ids of every footnote marker in the document, in order. */
export function footnoteIds(doc: PMNode): string[] {
  const ids: string[] = [];
  doc.descendants((n) => {
    if (n.type.name === "footnoteMarker") ids.push(String(n.attrs.footnoteId));
    return true;
  });
  return ids;
}

/** Structure signature: block count and the kind of each top-level block. */
const structure = (doc: PMNode) => doc.content.content.map((n) => n.type.name).join(",");

/**
 * Invariants a text rewrite must never break, checked on the document the
 * change WOULD produce, before anything is applied: every footnote marker is
 * still there in the same order, and the block structure (paragraphs,
 * headings, lists) is identical. Returns an Arabic reason, or null if safe.
 */
export function checkRewriteInvariants(before: PMNode, after: PMNode): string | null {
  const a = footnoteIds(before);
  const b = footnoteIds(after);
  if (a.length !== b.length || a.some((id, i) => id !== b[i])) return "كان التعديل سيمسّ رموز الحواشي، فأُلغي";
  if (structure(before) !== structure(after)) return "كان التعديل سيغيّر بنية الفقرات، فأُلغي";
  return null;
}

/** Merges index lists produced chunk by chunk into one: trims, drops empty
 * and duplicate lines, strips leading bullets/numbers, sorts alphabetically
 * in Arabic. Deterministic post-processing, not left to the model. */
export function mergeIndexLines(parts: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    for (const raw of part.split(/\r?\n/)) {
      const line = raw.replace(/^\s*(?:[-*•–—]|\d+[.)\-])\s*/, "").trim();
      const key = line.replace(/[\u064B-\u0652\u0670\u0640]/g, "");
      if (!line || seen.has(key)) continue;
      seen.add(key);
      out.push(line);
    }
  }
  return out.sort((x, y) => x.localeCompare(y, "ar"));
}
