import type { Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  Eraser,
  Heading2,
  Italic,
  List,
  ListOrdered,
  MoreHorizontal,
  Pilcrow,
  Underline,
} from "lucide-react";
import { Dropdown, type DropdownOption } from "./Dropdown";

type Align = "right" | "center" | "left" | "justify";
type ListKind = "none" | "bullet" | "ordered";
type BlockKind = "paragraph" | "heading";

const ICON = 14;
const Chevron = () => <ChevronDown size={10} aria-hidden className="opacity-60" />;

const ALIGN_OPTIONS: (DropdownOption & { value: Align })[] = [
  { value: "right", label: "محاذاة يمين", icon: <AlignRight size={ICON} /> },
  { value: "center", label: "محاذاة وسط", icon: <AlignCenter size={ICON} /> },
  { value: "left", label: "محاذاة يسار", icon: <AlignLeft size={ICON} /> },
  { value: "justify", label: "ضبط", icon: <AlignJustify size={ICON} /> },
];
const LIST_OPTIONS: (DropdownOption & { value: ListKind })[] = [
  { value: "none", label: "بلا قائمة", icon: <List size={ICON} /> },
  { value: "bullet", label: "قائمة نقطية", icon: <List size={ICON} /> },
  { value: "ordered", label: "قائمة مرقّمة", icon: <ListOrdered size={ICON} /> },
];
const BLOCK_OPTIONS: (DropdownOption & { value: BlockKind })[] = [
  { value: "paragraph", label: "نص عادي", icon: <Pilcrow size={ICON} /> },
  { value: "heading", label: "عنوان", icon: <Heading2 size={ICON} /> },
];

/** Formatting toolbar for the main editor, laid out in one row that never
 * wraps. Independent switches (bold, italic, underline) are buttons that
 * light up when active. Options that are alternatives of the same thing —
 * alignment, list type, paragraph style — are one dropdown each, showing
 * only the ACTIVE choice with the others folded inside. Only the rare
 * "remove formatting" sits behind "…". Everything calls real TipTap
 * (ProseMirror) commands on the editor instance. */
export function FormatToolbar({ editor }: { editor: Editor | null }) {
  if (!editor) return null;

  const align: Align =
    (["center", "left", "justify", "right"] as const).find((a) => editor.isActive({ textAlign: a })) ??
    "right"; // right is the natural alignment of Arabic text
  const list: ListKind = editor.isActive("bulletList") ? "bullet" : editor.isActive("orderedList") ? "ordered" : "none";
  const block: BlockKind = editor.isActive("heading") ? "heading" : "paragraph";

  const iconOf = <T extends string>(options: (DropdownOption & { value: T })[], v: T) =>
    options.find((o) => o.value === v)!.icon;

  const setList = (target: string) => {
    const chain = editor.chain().focus();
    if (target === "bullet") chain.toggleBulletList().run();
    else if (target === "ordered") chain.toggleOrderedList().run();
    else if (list === "bullet") chain.toggleBulletList().run();
    else if (list === "ordered") chain.toggleOrderedList().run();
  };

  const MARKS = [
    { title: "عريض", mark: "bold", Icon: Bold, run: () => editor.chain().focus().toggleBold().run() },
    { title: "مائل", mark: "italic", Icon: Italic, run: () => editor.chain().focus().toggleItalic().run() },
    { title: "تسطير", mark: "underline", Icon: Underline, run: () => editor.chain().focus().toggleUnderline().run() },
  ];

  return (
    <div role="toolbar" aria-label="تنسيق النص" className="flex flex-nowrap items-center gap-1.5 border-b border-border bg-paper-dim/40 px-2 py-1">
      <div className="flex items-center overflow-hidden rounded-md border border-border/70">
        {MARKS.map(({ title, mark, Icon, run }) => {
          const on = editor.isActive(mark);
          return (
            <button
              key={title}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={run}
              title={title}
              aria-label={title}
              aria-pressed={on}
              className={`flex h-7 w-7 items-center justify-center ${
                on ? "bg-bronze-light/60 text-ink" : "text-ink-soft hover:bg-white/60"
              }`}
            >
              <Icon size={ICON} />
            </button>
          );
        })}
      </div>

      <Dropdown
        label="المحاذاة"
        keepEditorFocus
        options={ALIGN_OPTIONS}
        value={align}
        onSelect={(v) => editor.chain().focus().setTextAlign(v as Align).run()}
        trigger={<>{iconOf(ALIGN_OPTIONS, align)}<Chevron /></>}
        triggerClassName="border border-border/70 px-1.5"
      />

      <Dropdown
        label="القوائم"
        keepEditorFocus
        options={LIST_OPTIONS}
        value={list}
        onSelect={setList}
        trigger={<>{iconOf(LIST_OPTIONS, list)}<Chevron /></>}
        triggerClassName={`border px-1.5 ${list === "none" ? "border-border/70" : "border-bronze/60 bg-bronze-light/40 text-ink"}`}
      />

      <Dropdown
        label="نمط الفقرة"
        keepEditorFocus
        options={BLOCK_OPTIONS}
        value={block}
        onSelect={(v) =>
          v === "heading"
            ? editor.chain().focus().setHeading({ level: 2 }).run()
            : editor.chain().focus().setParagraph().run()
        }
        trigger={<>{iconOf(BLOCK_OPTIONS, block)}<Chevron /></>}
        triggerClassName={`border px-1.5 ${block === "paragraph" ? "border-border/70" : "border-bronze/60 bg-bronze-light/40 text-ink"}`}
      />

      <Dropdown
        label="المزيد"
        mode="action"
        keepEditorFocus
        options={[{ value: "clear", label: "إزالة كل التنسيق", icon: <Eraser size={13} /> }]}
        onSelect={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
        trigger={<MoreHorizontal size={15} />}
        triggerClassName="w-7"
      />
    </div>
  );
}
