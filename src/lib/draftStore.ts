import type { JSONContent } from "@tiptap/core";
import type { FootnoteEntry } from "../types";
import { buildProjectFile, parseProjectFile } from "./projectFile";

/** How long after the last change the draft is written. */
export const DRAFT_DELAY_MS = 1500;

const DB_NAME = "masaed-draft";
const STORE = "draft";
const KEY = "current";

export type Draft = {
  document: { type: "doc"; content?: JSONContent[] };
  footnotes: FootnoteEntry[];
  savedAt: number;
};

function open(dbName = DB_NAME): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("التخزين الدائم غير متاح"));
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("تعذّر فتح المسودة"));
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, dbName?: string): Promise<T> {
  return open(dbName).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error("فشلت عملية المسودة"));
        };
      })
  );
}

/** The draft is stored in the SAME validated format as a saved project file,
 * so whatever can be loaded back is exactly what a project open accepts. */
export async function saveDraft(
  document: Draft["document"],
  footnotes: FootnoteEntry[],
  dbName?: string
): Promise<number> {
  const savedAt = Date.now();
  await run("readwrite", (s) => s.put({ json: buildProjectFile(document, footnotes, []), savedAt }, KEY), dbName);
  return savedAt;
}

export async function loadDraft(dbName?: string): Promise<Draft | null> {
  try {
    const raw = (await run<unknown>("readonly", (s) => s.get(KEY), dbName)) as
      | { json?: unknown; savedAt?: unknown }
      | undefined;
    if (!raw || typeof raw.json !== "string") return null;
    const project = parseProjectFile(raw.json);
    return {
      document: project.document,
      footnotes: project.footnotes,
      savedAt: typeof raw.savedAt === "number" ? raw.savedAt : 0,
    };
  } catch {
    return null; // missing, unreadable or invalid: behave as if there were no draft
  }
}

export async function clearDraft(dbName?: string): Promise<void> {
  await run("readwrite", (s) => s.delete(KEY), dbName);
}
