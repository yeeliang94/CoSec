import { Extension } from '@tiptap/react';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const key = new PluginKey<{ focused: boolean; used: boolean }>('insertionPoint');

/**
 * Keeps the place a field will go in sight while the author is elsewhere on the page: a line where
 * the cursor was, or a tint over the words the field will replace.
 */
export const InsertionPoint = Extension.create({
  name: 'insertionPoint',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: {
          init: () => ({ focused: false, used: false }),
          apply(tr, value) {
            const focused = tr.getMeta(key) as boolean | undefined;
            return focused === undefined ? value : { focused, used: value.used || focused };
          },
        },
        props: {
          handleDOMEvents: {
            focus: (view) => {
              view.dispatch(view.state.tr.setMeta(key, true).setMeta('addToHistory', false));
              return false;
            },
            blur: (view) => {
              view.dispatch(view.state.tr.setMeta(key, false).setMeta('addToHistory', false));
              return false;
            },
          },
          decorations(state) {
            const { focused, used } = key.getState(state)!;
            const { selection } = state;
            if (focused || !used || selection instanceof NodeSelection) return null;
            return DecorationSet.create(state.doc, [
              selection.empty
                ? Decoration.widget(
                    selection.from,
                    () => {
                      const mark = document.createElement('span');
                      mark.className = 'insertion-point';
                      return mark;
                    },
                    { side: -1, ignoreSelection: true },
                  )
                : Decoration.inline(selection.from, selection.to, { class: 'insertion-range' }),
            ]);
          },
        },
      }),
    ];
  },
});

/** Whether the author has ever put the cursor in this editor. */
export const hasInsertionPoint = (state: Parameters<typeof key.getState>[0]) =>
  Boolean(key.getState(state)?.used);
