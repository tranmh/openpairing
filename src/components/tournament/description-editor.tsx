"use client";

import { useEffect } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { normalizeLinkUrl } from "@/lib/description/link-url";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Code as CodeIcon,
  Link as LinkIcon,
  Eraser,
  Undo2,
  Redo2,
  Table as TableIcon,
  Trash2,
  RowsIcon,
  Columns3Icon,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";

interface DescriptionEditorProps {
  value: string;
  onChange: (html: string) => void;
  externalContent?: string;
  contentVersion?: number;
  /** false = view-only: contenteditable off, toolbar hidden. */
  editable?: boolean;
  /** Accessible name of the editing surface (a contenteditable textbox). */
  label?: string;
}

export function DescriptionEditor({
  value,
  onChange,
  externalContent,
  contentVersion,
  editable = true,
  label,
}: DescriptionEditorProps) {
  const t = useTranslations("tournament.description");
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
        },
      }),
      TableKit.configure({ table: { resizable: true } }),
    ],
    content: value || "",
    editable,
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
    editorProps: {
      attributes: {
        class:
          "prose prose-sm max-w-none min-h-[240px] p-3 focus:outline-none",
        "data-testid": "description-editor",
        ...(label ? { "aria-label": label } : {}),
      },
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (externalContent === undefined) return;
    editor.commands.setContent(externalContent, { emitUpdate: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentVersion, editor]);

  if (!editor) return null;

  return (
    <div className="rounded-md border" data-testid="description-editor-shell">
      {editable && <Toolbar editor={editor} translate={t} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({
  editor,
  translate,
}: {
  editor: Editor;
  translate: (k: string) => string;
}) {
  function btn(active: boolean, onClick: () => void, label: string, Icon: React.ComponentType<{ className?: string }>) {
    return (
      <Button
        type="button"
        variant={active ? "secondary" : "ghost"}
        size="sm"
        onClick={onClick}
        aria-label={label}
        title={label}
      >
        <Icon className="h-4 w-4" />
      </Button>
    );
  }

  function setLink() {
    const previous = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt(translate("linkPrompt"), previous ?? "https://");
    if (url === null) return;
    const href = normalizeLinkUrl(url);
    if (href === null) {
      // Empty or unsafe input → remove any existing link instead of applying
      // a broken/relative href.
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  }

  return (
    <div className="flex flex-wrap gap-1 border-b bg-muted/30 p-1" role="toolbar">
      {btn(editor.isActive("bold"), () => editor.chain().focus().toggleBold().run(), translate("bold"), Bold)}
      {btn(editor.isActive("italic"), () => editor.chain().focus().toggleItalic().run(), translate("italic"), Italic)}
      {btn(editor.isActive("underline"), () => editor.chain().focus().toggleUnderline().run(), translate("underline"), UnderlineIcon)}
      {btn(editor.isActive("strike"), () => editor.chain().focus().toggleStrike().run(), translate("strike"), Strikethrough)}
      <div className="mx-1 h-6 w-px bg-border" />
      {btn(editor.isActive("heading", { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), translate("heading2"), Heading2)}
      {btn(editor.isActive("heading", { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run(), translate("heading3"), Heading3)}
      <div className="mx-1 h-6 w-px bg-border" />
      {btn(editor.isActive("bulletList"), () => editor.chain().focus().toggleBulletList().run(), translate("bulletList"), List)}
      {btn(editor.isActive("orderedList"), () => editor.chain().focus().toggleOrderedList().run(), translate("orderedList"), ListOrdered)}
      {btn(editor.isActive("blockquote"), () => editor.chain().focus().toggleBlockquote().run(), translate("blockquote"), Quote)}
      {btn(editor.isActive("codeBlock"), () => editor.chain().focus().toggleCodeBlock().run(), translate("codeBlock"), CodeIcon)}
      <div className="mx-1 h-6 w-px bg-border" />
      {btn(editor.isActive("link"), setLink, translate("link"), LinkIcon)}
      {btn(false, () => editor.chain().focus().clearNodes().unsetAllMarks().run(), translate("clearFormatting"), Eraser)}
      <div className="mx-1 h-6 w-px bg-border" />
      {btn(
        editor.isActive("table"),
        () =>
          editor
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run(),
        translate("insertTable"),
        TableIcon,
      )}
      {editor.isActive("table") && (
        <>
          {btn(false, () => editor.chain().focus().addRowBefore().run(), translate("addRowBefore"), ChevronUp)}
          {btn(false, () => editor.chain().focus().addRowAfter().run(), translate("addRowAfter"), ChevronDown)}
          {btn(false, () => editor.chain().focus().addColumnBefore().run(), translate("addColumnBefore"), ChevronLeft)}
          {btn(false, () => editor.chain().focus().addColumnAfter().run(), translate("addColumnAfter"), ChevronRight)}
          {btn(false, () => editor.chain().focus().deleteRow().run(), translate("deleteRow"), RowsIcon)}
          {btn(false, () => editor.chain().focus().deleteColumn().run(), translate("deleteColumn"), Columns3Icon)}
          {btn(false, () => editor.chain().focus().deleteTable().run(), translate("deleteTable"), Trash2)}
        </>
      )}
      <div className="mx-1 h-6 w-px bg-border" />
      {btn(false, () => editor.chain().focus().undo().run(), translate("undo"), Undo2)}
      {btn(false, () => editor.chain().focus().redo().run(), translate("redo"), Redo2)}
    </div>
  );
}
