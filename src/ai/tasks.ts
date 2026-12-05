/** The assistant's tasks as DATA: what each is, how it is applied and how it
 * is chunked. The wording of the instructions (prompts) lives on the server
 * next to the model; the app only names the task. Adding a task means adding
 * an entry here and (if it rewrites text) a validator in guards.ts. */
export type TaskId = "tashkeel" | "tasheeh" | "hamzat" | "tarqeem" | "faharis" | "custom";
export type RewriteTaskId = "tashkeel" | "tasheeh" | "hamzat" | "tarqeem";

export type TaskSpec = {
  id: TaskId;
  label: string;
  /** rewrite: replaces text in place, run by run. analyze: produces a new
   * artefact (an index) and never touches the text. custom: free instruction. */
  kind: "rewrite" | "analyze" | "custom";
  /** Largest chunk sent in one request. */
  maxChars: number;
};

export const TASKS: Record<TaskId, TaskSpec> = {
  tashkeel: { id: "tashkeel", label: "تشكيل", kind: "rewrite", maxChars: 2000 },
  tasheeh: { id: "tasheeh", label: "تصحيح", kind: "rewrite", maxChars: 2500 },
  hamzat: { id: "hamzat", label: "توحيد الهمزات", kind: "rewrite", maxChars: 3000 },
  tarqeem: { id: "tarqeem", label: "ترقيم", kind: "rewrite", maxChars: 2500 },
  faharis: { id: "faharis", label: "فهارس", kind: "analyze", maxChars: 6000 },
  custom: { id: "custom", label: "طلب حر", kind: "custom", maxChars: 6000 },
};

export const REWRITE_TASKS: RewriteTaskId[] = ["tashkeel", "tasheeh", "hamzat", "tarqeem"];
