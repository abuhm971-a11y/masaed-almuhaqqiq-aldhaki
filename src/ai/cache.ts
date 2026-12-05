import type { ResultCache } from "../lib/assistRuns";

/** Small LRU bounded by total characters, so repeating a task on text that
 * was already processed costs nothing and never calls the model again. */
export function createResultCache(maxChars = 2_000_000): ResultCache & { size(): number; clear(): void } {
  const map = new Map<string, string>();
  let chars = 0;
  return {
    get(key) {
      const v = map.get(key);
      if (v !== undefined) {
        map.delete(key);
        map.set(key, v); // most recently used goes last
      }
      return v;
    },
    set(key, value) {
      const old = map.get(key);
      if (old !== undefined) chars -= key.length + old.length;
      map.delete(key);
      map.set(key, value);
      chars += key.length + value.length;
      while (chars > maxChars && map.size > 1) {
        const [k, v] = map.entries().next().value as [string, string];
        map.delete(k);
        chars -= k.length + v.length;
      }
    },
    size: () => map.size,
    clear() {
      map.clear();
      chars = 0;
    },
  };
}

export const sharedCache = createResultCache();
