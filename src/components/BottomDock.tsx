import { ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export type DockTab = { key: string; label: string; badge?: number; content: ReactNode };

const DEFAULT_PCT = 36;
const MIN_PCT = 12;
const MAX_PCT = 70;

type Saved = { active?: string; pct?: number; collapsed?: boolean };

function load(storageKey: string): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

/**
 * The tools under the text, in ONE dock instead of a stack that grows and
 * swallows the editor. The text area always keeps its own share: the dock
 * has a fixed default height (a percentage of the column) that only the
 * researcher changes — by dragging the handle, with the arrow keys, or by
 * folding the dock away temporarily — and each tab scrolls inside the dock.
 * Tabs stay mounted (just hidden) so nothing typed or selected is lost
 * when switching. The choice is remembered in this browser.
 */
export function BottomDock({ tabs, storageKey = "masaed-dock" }: { tabs: DockTab[]; storageKey?: string }) {
  const saved = useRef(load(storageKey)).current;
  const [active, setActive] = useState(tabs.some((t) => t.key === saved.active) ? saved.active! : tabs[0].key);
  const [pct, setPct] = useState(
    typeof saved.pct === "number" ? Math.min(MAX_PCT, Math.max(MIN_PCT, saved.pct)) : DEFAULT_PCT
  );
  const [collapsed, setCollapsed] = useState(saved.collapsed === true);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ active, pct, collapsed }));
    } catch {
      /* storage unavailable: the layout just lasts for this session */
    }
  }, [active, pct, collapsed, storageKey]);

  const setFromPointer = (clientY: number) => {
    const column = rootRef.current?.parentElement;
    if (!column) return;
    const rect = column.getBoundingClientRect();
    if (rect.height <= 0) return;
    setPct(Math.min(MAX_PCT, Math.max(MIN_PCT, ((rect.bottom - clientY) / rect.height) * 100)));
  };

  return (
    <div
      ref={rootRef}
      className="flex shrink-0 flex-col border-t border-border bg-paper-dim/30"
      style={collapsed ? undefined : { height: `max(140px, min(${pct}%, calc(100% - 360px)))` }}
    >
      {!collapsed && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="تغيير ارتفاع الأدوات السفلية"
          aria-valuemin={MIN_PCT}
          aria-valuemax={MAX_PCT}
          aria-valuenow={Math.round(pct)}
          tabIndex={0}
          title="اسحب لتغيير الارتفاع، وانقر مرتين للعودة إلى الافتراضي"
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => dragging.current && setFromPointer(e.clientY)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          onDoubleClick={() => setPct(DEFAULT_PCT)}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") setPct((v) => Math.min(MAX_PCT, v + 3));
            else if (e.key === "ArrowDown") setPct((v) => Math.max(MIN_PCT, v - 3));
            else if (e.key === "Home") setPct(DEFAULT_PCT);
            else return;
            e.preventDefault();
          }}
          className="flex h-2.5 shrink-0 cursor-row-resize touch-none items-center justify-center hover:bg-bronze/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-bronze"
        >
          <span className="h-0.5 w-10 rounded bg-border" />
        </div>
      )}

      <div role="tablist" aria-label="أدوات التحقيق" className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.key}
              role="tab"
              id={`dock-tab-${t.key}`}
              aria-selected={active === t.key}
              aria-controls={`dock-panel-${t.key}`}
              onClick={() => {
                setActive(t.key);
                setCollapsed(false);
              }}
              className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-xs ${
                active === t.key && !collapsed ? "bg-bronze text-white" : "text-ink-soft hover:bg-white/60"
              }`}
            >
              <span>{t.label}</span>
              {!!t.badge && (
                <span className={`rounded-full px-1.5 text-[10px] ${active === t.key && !collapsed ? "bg-white/25" : "bg-bronze-light/60 text-ink"}`}>
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>
        <button
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          title={collapsed ? "إظهار الأدوات السفلية" : "إخفاء الأدوات السفلية مؤقتاً"}
          aria-label={collapsed ? "إظهار الأدوات السفلية" : "إخفاء الأدوات السفلية مؤقتاً"}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-white/60"
        >
          {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>

      {!collapsed &&
        tabs.map((t) => (
          <div
            key={t.key}
            role="tabpanel"
            id={`dock-panel-${t.key}`}
            aria-labelledby={`dock-tab-${t.key}`}
            hidden={active !== t.key}
            className="min-h-0 flex-1 overflow-auto"
          >
            {t.content}
          </div>
        ))}
    </div>
  );
}
