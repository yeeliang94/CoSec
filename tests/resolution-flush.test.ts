import { describe, expect, it } from 'vitest';
import { flushForms, type FormFlush } from '../src/components/resolution/use-case-autosave';

/** A form that keeps its answer in `value`, as the screen shows it, and what the server has. */
function form(value: string | null, saving: (f: { value: string | null }) => void = () => {}) {
  const state = { value, saved: [] as (string | null)[] };
  const flush: FormFlush = {
    // The screen still shows the values as unsaved right after a save.
    unsaved: () => (state.value === null ? null : [state.value]),
    save: async () => {
      const sent = state.value;
      await Promise.resolve();
      saving(state);
      state.saved.push(sent);
    },
  };
  return { state, flush };
}

describe('saving everything before an action relies on it', () => {
  it('saves each changed form once, and leaves unchanged ones alone', async () => {
    const changed = form('a');
    const clean = form(null);
    await flushForms(() => [changed.flush, clean.flush]);
    expect(changed.state.saved).toEqual(['a']);
    expect(clean.state.saved).toEqual([]);
  });
  it('saves again what was typed while a save was under way, in either form', async () => {
    const details = form('a', (f) => (f.value = 'b'));
    const answers = form('x', () => (details.state.value = 'c'));
    await flushForms(() => [details.flush, answers.flush]);
    expect(details.state.saved.at(-1)).toBe('b');
    expect(details.state.saved).toContain('c');
    expect(answers.state.saved).toEqual(['x']);
  });
  it('refuses when edits keep coming, or a form cannot be saved', async () => {
    let n = 0;
    const typing = form('0', (f) => (f.value = String(++n)));
    await expect(flushForms(() => [typing.flush])).rejects.toThrow('not saved yet');
    const blank: FormFlush = {
      unsaved: () => {
        throw new Error('Enter a title');
      },
      save: async () => {},
    };
    await expect(flushForms(() => [blank])).rejects.toThrow('Enter a title');
  });
});
