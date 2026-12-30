'use client';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import type {
  BlockNode,
  FieldDefinition,
  Predicate,
  RecordProperty,
  SignerRole,
} from '@/domain/resolution/model';
import { fromTiptap, toTiptap, type ConvertIssue, type ConvertMode } from './convert';
import { Dropdown, Icon, Message, RowMenu, StatusLine, type RowMenuItem } from '@/components/ui';
import { errorText, postForm } from '@/components/resolution/api';
import { findBlanks, INLINE_PART } from './blanks';
import { hasInsertionPoint, InsertionPoint } from './insertion-point';
import { cleanWordHtml, isWordHtml } from './word-html';
import {
  CheckboxChip,
  ChoiceTextChip,
  ClauseSlot,
  Condition,
  FieldChip,
  Indent,
  PageBreak,
  Repeat,
  SectionBreak,
  SignatureBlock,
  TemplateFieldsContext,
  TemplateTable,
} from './nodes';

/** The three ways a field chip can print its value. */
export type ChipKind = 'field' | 'choiceText' | 'checkbox';
export type ChoiceStyle = 'strikeOthers' | 'omitOthers';

export type SelectionContext =
  | { kind: 'field'; pos: number; fieldId: string; property: RecordProperty | null }
  | {
      kind: 'choiceText';
      pos: number;
      fieldId: string;
      style: ChoiceStyle;
      separator: string | null;
    }
  | { kind: 'checkbox'; pos: number; fieldId: string }
  | { kind: 'section'; pos: number; orientation: 'portrait' | 'landscape' }
  | { kind: 'condition'; pos: number; when: Predicate | null }
  | { kind: 'repeat'; pos: number; fieldId: string; emptyText: string | null }
  | { kind: 'clauseSlot'; pos: number; numbering: 'none' | 'decimal' }
  | { kind: 'signatureBlock'; pos: number; role: SignerRole; heading: string | null };

export type TemplateEditorHandle = {
  insertField: (fieldId: string, property?: RecordProperty | null) => void;
  /** The words selected in the wording, which the next field will replace. */
  selectedText?: () => string;
  /** Turns the blanks with these names into their fields; `before` are the fields they were named by. */
  fillBlanks?: (fieldIds: Map<string, string>, before: readonly FieldDefinition[]) => void;
  /** Asks for a Word file and puts its wording at the cursor. */
  importWord?: () => void;
  updateNode: (pos: number, attrs: Record<string, unknown>) => void;
  /** Changes how a field chip prints (value, options or tick box), keeping its field. */
  setChipKind: (pos: number, kind: ChipKind) => void;
  unwrapNode: (pos: number) => void;
  deleteNode: (pos: number) => void;
  focusBlock: (index: number) => void;
  focus: () => void;
};

/** Swaps a value chip for another kind at the same place, keeping the field id. */
export function replaceChip(editor: Editor, pos: number, kind: ChipKind) {
  editor
    .chain()
    .command(({ tr, state }) => {
      const node = tr.doc.nodeAt(pos);
      const type = state.schema.nodes[kind];
      if (!node || !type || !['field', 'choiceText', 'checkbox'].includes(node.type.name))
        return false;
      const fieldId = node.attrs.fieldId;
      const attrs =
        kind === 'field'
          ? { fieldId, property: null }
          : kind === 'choiceText'
            ? { fieldId, style: 'strikeOthers', separator: null }
            : { fieldId };
      tr.replaceWith(pos, pos + node.nodeSize, type.create(attrs));
      tr.setSelection(NodeSelection.create(tr.doc, pos));
      return true;
    })
    .run();
}

/** Every line of text in the open editor, with where each starts. */
function linesIn(editor: Editor) {
  const lines: { text: string; pos: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = '';
    node.forEach((child) => {
      text += child.isText
        ? child.text
        : (child.type.name === 'hardBreak' ? '\n' : INLINE_PART).repeat(child.nodeSize);
    });
    lines.push({ text, pos: pos + 1 });
    return false;
  });
  return lines;
}

export function contextOf(editor: Editor): SelectionContext | null {
  const { selection } = editor.state;
  const describe = (
    name: string,
    pos: number,
    attrs: Record<string, unknown>,
  ): SelectionContext | null => {
    switch (name) {
      case 'field':
        return {
          kind: 'field',
          pos,
          fieldId: String(attrs.fieldId || ''),
          property: (attrs.property as RecordProperty) || null,
        };
      case 'choiceText':
        return {
          kind: 'choiceText',
          pos,
          fieldId: String(attrs.fieldId || ''),
          style: attrs.style === 'omitOthers' ? 'omitOthers' : 'strikeOthers',
          separator: typeof attrs.separator === 'string' ? attrs.separator : null,
        };
      case 'checkbox':
        return { kind: 'checkbox', pos, fieldId: String(attrs.fieldId || '') };
      case 'section':
        return {
          kind: 'section',
          pos,
          orientation: attrs.orientation === 'portrait' ? 'portrait' : 'landscape',
        };
      case 'condition':
        return { kind: 'condition', pos, when: (attrs.when as Predicate) || null };
      case 'repeat':
        return {
          kind: 'repeat',
          pos,
          fieldId: String(attrs.fieldId || ''),
          emptyText: (attrs.emptyText as string) ?? null,
        };
      case 'clauseSlot':
        return {
          kind: 'clauseSlot',
          pos,
          numbering: attrs.numbering === 'none' ? 'none' : 'decimal',
        };
      case 'signatureBlock':
        return {
          kind: 'signatureBlock',
          pos,
          role: attrs.role as SignerRole,
          heading: (attrs.heading as string) || null,
        };
      default:
        return null;
    }
  };
  if (selection instanceof NodeSelection) {
    const found = describe(selection.node.type.name, selection.from, selection.node.attrs);
    if (found) return found;
  }
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === 'condition' || node.type.name === 'repeat')
      return describe(node.type.name, $from.before(depth), node.attrs);
  }
  return null;
}

export function TemplateEditor({
  value,
  mode,
  label,
  fields,
  readOnly = false,
  onChange,
  onIssues,
  onSelection,
  onRequestField,
  onEditNode,
  handleRef,
}: {
  value: BlockNode[];
  mode: ConvertMode;
  label: string;
  fields: FieldDefinition[];
  readOnly?: boolean;
  onChange: (blocks: BlockNode[], issues: ConvertIssue[]) => void;
  /** Problems found while loading stored content; they stay until the content is reloaded. */
  onIssues?: (issues: ConvertIssue[]) => void;
  onSelection?: (context: SelectionContext | null) => void;
  onRequestField?: () => void;
  onEditNode?: () => void;
  handleRef?: React.Ref<TemplateEditorHandle>;
}) {
  const initial = useMemo(() => toTiptap(value, mode), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Content lost on load blocks saving for this editor's life. Placeholder issues are re-reported
  // by fromTiptap while the placeholder remains, so they clear once it is removed.
  const loadIssues = useRef(initial.issues.filter((issue) => !issue.live));
  const callbacks = useRef({ onChange, onSelection });
  callbacks.current = { onChange, onSelection };
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editable: !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        blockquote: false,
        codeBlock: false,
        code: false,
        horizontalRule: false,
        link: false,
        trailingNode: false,
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Indent,
      TemplateTable,
      TableRow,
      TableHeader,
      TableCell,
      FieldChip,
      ChoiceTextChip,
      CheckboxChip,
      Condition,
      Repeat,
      PageBreak,
      SectionBreak,
      InsertionPoint,
      ...(mode === 'assembly' ? [ClauseSlot, SignatureBlock] : []),
    ],
    content: initial.doc,
    editorProps: {
      attributes: {
        'aria-label': label,
        'aria-multiline': 'true',
        role: 'textbox',
        class: 'template-canvas-content',
      },
      transformPastedHTML: (html) => (isWordHtml(html) ? cleanWordHtml(html).html : html),
    },
    onUpdate: ({ editor }) => {
      const result = fromTiptap(editor.getJSON() as never, mode);
      callbacks.current.onChange(result.blocks, [...loadIssues.current, ...result.issues]);
    },
    onSelectionUpdate: ({ editor }) => callbacks.current.onSelection?.(contextOf(editor)),
  });
  useEffect(() => {
    if (initial.issues.length) onIssues?.(initial.issues);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Changing editability must not count as an edit.
    if (editor && editor.isEditable === readOnly) editor.setEditable(!readOnly, false);
  }, [editor, readOnly]);

  const updateNode = useCallback(
    (pos: number, attrs: Record<string, unknown>) => {
      if (!editor) return;
      editor
        .chain()
        .command(({ tr }) => {
          const node = tr.doc.nodeAt(pos);
          if (!node) return false;
          // Attribute steps keep a selected chip selected (a markup change would replace it).
          for (const [key, value] of Object.entries(attrs)) tr.setNodeAttribute(pos, key, value);
          return true;
        })
        .run();
      callbacks.current.onSelection?.(contextOf(editor));
    },
    [editor],
  );
  const setChipKind = useCallback(
    (pos: number, kind: ChipKind) => {
      if (editor) replaceChip(editor, pos, kind);
      if (editor) callbacks.current.onSelection?.(contextOf(editor));
    },
    [editor],
  );

  const picker = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<{ key: number; text: string; failed: boolean }>();
  const importFile = async (file: File) => {
    if (!editor) return;
    setImporting(true);
    setImported(undefined);
    try {
      const form = new FormData();
      form.set('file', file);
      const word = await postForm<{ html: string; pictures: boolean }>('/api/templates/word', form);
      if (editor.isDestroyed) return;
      const { html, splitCells } = cleanWordHtml(word.html);
      if (editor.isEmpty) editor.commands.setContent(html, { emitUpdate: true });
      else editor.commands.insertContent(html);
      editor.commands.focus();
      const changed = [
        word.pictures ? 'pictures left out' : '',
        splitCells ? 'merged cells split' : '',
      ].filter(Boolean);
      setImported({
        key: Date.now(),
        text: ['Word file imported', ...changed].join(', '),
        failed: false,
      });
    } catch (error) {
      setImported({ key: Date.now(), text: errorText(error), failed: true });
    } finally {
      setImporting(false);
    }
  };

  useImperativeHandle(
    handleRef,
    () => ({
      selectedText() {
        if (!editor || editor.state.selection instanceof NodeSelection) return '';
        const { from, to } = editor.state.selection;
        return editor.state.doc.textBetween(from, to, ' ', '').replace(/\s+/g, ' ').trim();
      },
      fillBlanks(fieldIds, before) {
        if (!editor) return;
        const lines = linesIn(editor);
        const { tr, schema } = editor.state;
        // Last first, so the earlier places stay right.
        for (const blank of findBlanks(
          lines.map((line) => line.text),
          before,
        ).reverse()) {
          const fieldId = fieldIds.get(blank.label);
          if (!fieldId) continue;
          const { pos } = lines[blank.line];
          tr.replaceWith(
            pos + blank.start,
            pos + blank.end,
            schema.nodes.field.create({ fieldId, property: null }),
          );
        }
        if (tr.docChanged) editor.view.dispatch(tr);
      },
      importWord: () => picker.current?.click(),
      insertField(fieldId, property = null) {
        if (!editor) return;
        // With no cursor yet the field goes at the end, never into the first or last table.
        if (!hasInsertionPoint(editor.state)) {
          const { doc } = editor.state;
          if (doc.lastChild?.type.name !== 'paragraph')
            editor.commands.insertContentAt(doc.content.size, { type: 'paragraph' });
          editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        }
        // Focus synchronously so typing continues in the canvas, not on the clicked button.
        editor.view.focus();
        const field = { type: 'field', attrs: { fieldId, property } };
        const { selection } = editor.state;
        // A selected part (a wording slot, a signature block, another field) is never replaced:
        // the field goes in just after it, in a paragraph of its own after a block.
        if (selection instanceof NodeSelection) {
          const block = selection.node.isBlock;
          editor
            .chain()
            .insertContentAt(selection.to, block ? { type: 'paragraph', content: [field] } : field)
            .run();
          return;
        }
        editor.chain().insertContent(field).run();
      },
      updateNode,
      setChipKind,
      unwrapNode(pos) {
        if (!editor) return;
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            const node = tr.doc.nodeAt(pos);
            if (!node) return false;
            tr.replaceWith(pos, pos + node.nodeSize, node.content);
            return true;
          })
          .run();
      },
      deleteNode(pos) {
        if (!editor) return;
        editor
          .chain()
          .focus()
          .command(({ tr }) => {
            const node = tr.doc.nodeAt(pos);
            if (!node) return false;
            tr.delete(pos, pos + node.nodeSize);
            return true;
          })
          .run();
      },
      focusBlock(index) {
        if (!editor) return;
        let target = -1;
        editor.state.doc.forEach((_node, offset, i) => {
          if (i === index) target = offset;
        });
        if (target < 0) return;
        editor
          .chain()
          .focus()
          .setTextSelection(target + 1)
          .scrollIntoView()
          .run();
        editor.view.dom.closest('.template-editor')?.scrollIntoView({ block: 'nearest' });
      },
      focus() {
        editor?.commands.focus();
      },
    }),
    [editor, updateNode, setChipKind],
  );

  const editNode = useCallback(
    (pos: number) => {
      if (!editor) return;
      const node = editor.state.doc.nodeAt(pos);
      if (!node) return;
      if (node.isAtom) editor.chain().setNodeSelection(pos).run();
      else
        editor
          .chain()
          .setTextSelection(pos + 2)
          .run();
      callbacks.current.onSelection?.(contextOf(editor));
      onEditNode?.();
    },
    [editor, onEditNode],
  );

  return (
    <TemplateFieldsContext.Provider value={{ fields, onEdit: editNode }}>
      <div className="template-editor">
        {readOnly || !editor ? null : (
          <Toolbar
            editor={editor}
            mode={mode}
            onRequestField={onRequestField}
            onImportWord={() => picker.current?.click()}
            onEditNode={() => {
              callbacks.current.onSelection?.(contextOf(editor));
              onEditNode?.();
            }}
          />
        )}
        <input
          ref={picker}
          type="file"
          accept=".docx"
          hidden
          aria-label={`Word file for ${label}`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void importFile(file);
          }}
        />
        {importing ? (
          <p className="template-import" role="status">
            Reading the Word file…
          </p>
        ) : imported ? (
          <div className="template-import">
            {imported.failed ? (
              <Message
                kind="failure"
                action={
                  <button type="button" className="link" onClick={() => picker.current?.click()}>
                    Choose another file
                  </button>
                }
              >
                {imported.text}
              </Message>
            ) : (
              <StatusLine key={imported.key} onExpire={() => setImported(undefined)}>
                {imported.text}
              </StatusLine>
            )}
          </div>
        ) : null}
        <div className="template-canvas">
          <EditorContent editor={editor} />
          {!editor ? (
            <div className="skeleton" role="status">
              Loading editor…
            </div>
          ) : null}
        </div>
      </div>
    </TemplateFieldsContext.Provider>
  );
}

const TEXT_STYLES = [
  { value: 'p', label: 'Text' },
  { value: '1', label: 'Heading 1' },
  { value: '2', label: 'Heading 2' },
  { value: '3', label: 'Heading 3' },
];
const TABLE_LINES = [
  { value: 'grid', label: 'All lines' },
  { value: 'outer', label: 'Outer box' },
  { value: 'none', label: 'No lines' },
];

const ALIGNMENTS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Centre' },
  { value: 'right', label: 'Right' },
  { value: 'justify', label: 'Justify' },
];

/**
 * One row at every width: what changes as you type stays a button, everything else is in a menu
 * named for it. The Table menu is there only inside a table.
 */
function Toolbar({
  editor,
  mode,
  onRequestField,
  onEditNode,
  onImportWord,
}: {
  editor: Editor;
  mode: ConvertMode;
  onRequestField?: () => void;
  onEditNode: () => void;
  onImportWord: () => void;
}) {
  const chain = () => editor.chain().focus();
  // A selected chip or block is never replaced by what is inserted: the new part goes after it.
  const insertion = () =>
    chain().command(({ tr }) => {
      if (tr.selection instanceof NodeSelection)
        tr.setSelection(Selection.near(tr.doc.resolve(tr.selection.to), 1));
      return true;
    });
  const level = [1, 2, 3].find((n) => editor.isActive('heading', { level: n }));
  const button = (
    name: string,
    content: ReactNode,
    run: () => unknown,
    options: { active?: boolean; disabled?: boolean } = {},
  ) => (
    <button
      type="button"
      key={name}
      aria-label={name}
      title={name}
      aria-pressed={options.active}
      className={options.active ? 'active' : ''}
      disabled={options.disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => run()}
    >
      {content}
    </button>
  );
  const menu = (name: string, items: RowMenuItem[]) => (
    <RowMenu
      name={name}
      items={items}
      trigger={
        <>
          {name}
          <Icon kind="chevron" size={12} />
        </>
      }
    />
  );
  const insertBlock = (type: 'condition' | 'repeat') => {
    const attrs = type === 'condition' ? { when: null } : { fieldId: '', emptyText: null };
    const ok = chain().wrapIn(type, attrs).run();
    if (!ok)
      insertion()
        .insertContent({ type, attrs, content: [{ type: 'paragraph' }] })
        .run();
    onEditNode();
  };
  const border = String(editor.getAttributes('table').border || 'grid');
  return (
    <div className="editor-toolbar template-toolbar" role="group" aria-label="Template formatting">
      <Dropdown
        aria-label="Text style"
        options={TEXT_STYLES}
        value={level ? String(level) : 'p'}
        onChange={(value) => {
          if (value === 'p') chain().setParagraph().run();
          else
            chain()
              .setHeading({ level: Number(value) as 1 | 2 | 3 })
              .run();
        }}
      />
      <span className="toolbar-group">
        {button('Bold', <b>B</b>, () => chain().toggleBold().run(), {
          active: editor.isActive('bold'),
        })}
        {button('Italic', <i>I</i>, () => chain().toggleItalic().run(), {
          active: editor.isActive('italic'),
        })}
        {button('Underline', <u>U</u>, () => chain().toggleUnderline().run(), {
          active: editor.isActive('underline'),
        })}
        {button('Strikethrough', <s>S</s>, () => chain().toggleStrike().run(), {
          active: editor.isActive('strike'),
        })}
      </span>
      {menu(
        'Align',
        ALIGNMENTS.map(({ value, label }) => ({
          label,
          checked:
            editor.isActive({ textAlign: value }) ||
            (value === 'left' && !ALIGNMENTS.some((a) => editor.isActive({ textAlign: a.value }))),
          onSelect: () => chain().setTextAlign(value).run(),
        })),
      )}
      {menu('List', [
        {
          label: 'Bulleted list',
          checked: editor.isActive('bulletList'),
          onSelect: () => chain().toggleBulletList().run(),
        },
        {
          label: 'Numbered list',
          checked: editor.isActive('orderedList'),
          onSelect: () => chain().toggleOrderedList().run(),
        },
        { label: 'Indent', onSelect: () => chain().indent().run() },
        { label: 'Outdent', onSelect: () => chain().outdent().run() },
      ])}
      {menu('Insert', [
        { label: 'Word file', onSelect: onImportWord },
        ...(onRequestField ? [{ label: 'Field', onSelect: onRequestField }] : []),
        { label: 'Condition', onSelect: () => insertBlock('condition') },
        { label: 'Repeat', onSelect: () => insertBlock('repeat') },
        ...(editor.isActive('table')
          ? []
          : [
              {
                label: 'Table',
                onSelect: () =>
                  insertion().insertTable({ rows: 2, cols: 2, withHeaderRow: false }).run(),
              },
            ]),
        {
          label: 'Page break',
          onSelect: () => insertion().insertContent({ type: 'pageBreak' }).run(),
        },
        {
          label: 'New page section',
          onSelect: () => {
            insertion()
              .insertContent({ type: 'section', attrs: { orientation: 'landscape' } })
              .run();
            onEditNode();
          },
        },
        ...(mode === 'assembly'
          ? [
              {
                label: 'Wording slot',
                onSelect: () =>
                  insertion()
                    .insertContent({ type: 'clauseSlot', attrs: { numbering: 'decimal' } })
                    .run(),
              },
              {
                label: 'Signature block',
                onSelect: () => {
                  insertion()
                    .insertContent({ type: 'signatureBlock', attrs: { role: 'directors' } })
                    .run();
                  onEditNode();
                },
              },
            ]
          : []),
      ])}
      {editor.isActive('table')
        ? menu('Table', [
            { label: 'Add row', onSelect: () => chain().addRowAfter().run() },
            { label: 'Add column', onSelect: () => chain().addColumnAfter().run() },
            { label: 'Remove row', onSelect: () => chain().deleteRow().run() },
            { label: 'Remove column', onSelect: () => chain().deleteColumn().run() },
            {
              label: 'Header row',
              checked: editor.isActive('tableHeader'),
              onSelect: () => chain().toggleHeaderRow().run(),
            },
            ...TABLE_LINES.map(({ value, label }) => ({
              label,
              checked: border === value,
              onSelect: () => chain().updateAttributes('table', { border: value }).run(),
            })),
            { label: 'Remove table', danger: true, onSelect: () => chain().deleteTable().run() },
          ])
        : null}
      <span className="toolbar-group toolbar-end">
        {button('Undo', <Icon kind="undo" />, () => chain().undo().run(), {
          disabled: !editor.can().undo(),
        })}
        {button('Redo', <Icon kind="redo" />, () => chain().redo().run(), {
          disabled: !editor.can().redo(),
        })}
      </span>
    </div>
  );
}
