import { assistText } from "../lib/supabaseClient";
import type { TaskId } from "./tasks";

/** One request to "an AI". The app never talks to a vendor directly; it
 * talks to a provider, so the engine behind it (server-side Gemini today, a
 * different key, a different model, a local mock) can change without any
 * other code changing. */
export type AiRequest = { task: TaskId; text: string; instruction?: string };

export interface AiProvider {
  id: string;
  label: string;
  run(request: AiRequest): Promise<string>;
}

/** Default: the Supabase edge function (holds the Gemini key server-side). */
export const edgeProvider: AiProvider = {
  id: "edge-gemini",
  label: "Gemini عبر خادم المشروع",
  run: ({ task, text, instruction }) => assistText(text, task, instruction),
};

let active: AiProvider = edgeProvider;
export const getProvider = () => active;
export const setProvider = (p: AiProvider) => {
  active = p;
};

/** A provider backed by a plain function — for tests and offline work. */
export const functionProvider = (id: string, fn: (r: AiRequest) => Promise<string> | string): AiProvider => ({
  id,
  label: id,
  run: async (r) => fn(r),
});
