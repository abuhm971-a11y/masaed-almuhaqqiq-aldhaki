import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type DropdownOption = {
  value: string;
  label: string;
  icon?: ReactNode;
  /** "radio": one of several (the selected one is marked); "checkbox": an
   * on/off setting; "action": just runs. Defaults to the menu's `mode`. */
  type?: "radio" | "checkbox" | "action";
  checked?: boolean;
};

/**
 * A small menu button used wherever several options do the same kind of job
 * (alignment, list type, paragraph style…): the trigger shows only the
 * ACTIVE choice and the rest drop down on demand. It closes on a second
 * click, outside click, Escape or Tab, supports the arrow keys, and opens
 * from the start edge (the right in RTL).
 */
export function Dropdown({
  label,
  options,
  value,
  mode = "radio",
  onSelect,
  trigger,
  triggerClassName = "",
  menuClassName = "",
  keepEditorFocus = false,
}: {
  /** Accessible name of the control, e.g. "المحاذاة". */
  label: string;
  options: DropdownOption[];
  /** The selected option's value (for radio menus). */
  value?: string;
  mode?: "radio" | "checkbox" | "action";
  onSelect: (value: string) => void;
  trigger: ReactNode;
  triggerClassName?: string;
  menuClassName?: string;
  /** Toolbar buttons must not steal the text editor's selection. */
  keepEditorFocus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const items = () =>
    Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? []);

  const focusItem = (index: number) => {
    const list = items();
    if (list.length) list[(index + list.length) % list.length].focus();
  };

  const openAndFocus = (index: "active" | "first" | "last") => {
    setOpen(true);
    requestAnimationFrame(() => {
      const list = items();
      if (!list.length) return;
      if (index === "last") list[list.length - 1].focus();
      else if (index === "active") (list.find((b) => b.getAttribute("aria-checked") === "true") ?? list[0]).focus();
      else list[0].focus();
    });
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      openAndFocus("active");
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openAndFocus("last");
    }
  };

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusItem(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusItem(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusItem(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusItem(list.length - 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  const keepFocus = keepEditorFocus ? (e: React.MouseEvent) => e.preventDefault() : undefined;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        title={label}
        onMouseDown={keepFocus}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onTriggerKeyDown}
        className={`flex h-7 items-center justify-center gap-0.5 rounded-md text-ink-soft hover:bg-white/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-bronze ${
          open ? "bg-white/70" : ""
        } ${triggerClassName}`}
      >
        {trigger}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className={`absolute start-0 top-full z-30 mt-1 min-w-[10rem] whitespace-nowrap rounded-md border border-border bg-white py-1 shadow-lg ${menuClassName}`}
        >
          {options.map((o) => {
            const type = o.type ?? mode;
            const checked = type === "radio" ? o.value === value : type === "checkbox" ? !!o.checked : undefined;
            return (
              <button
                key={o.value}
                type="button"
                role={type === "radio" ? "menuitemradio" : type === "checkbox" ? "menuitemcheckbox" : "menuitem"}
                aria-checked={checked}
                tabIndex={-1}
                onMouseDown={keepFocus}
                onClick={() => {
                  onSelect(o.value);
                  setOpen(false);
                  if (!keepEditorFocus) triggerRef.current?.focus();
                }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-start text-xs text-ink hover:bg-paper-dim focus:bg-paper-dim focus:outline-none ${
                  checked ? "font-semibold" : ""
                }`}
              >
                {o.icon && <span className="text-ink-soft">{o.icon}</span>}
                <span className="flex-1">{o.label}</span>
                {checked && <Check size={13} className="text-bronze" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
