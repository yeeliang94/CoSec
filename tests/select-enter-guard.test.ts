import { describe, expect, it } from 'vitest';
import { isEnterOnFormSelect } from '../src/components/select-enter-guard';

const select = (form: object | null) => ({ tagName: 'SELECT', form }) as unknown as EventTarget;

describe('Enter on a list inside a form', () => {
  it('is stopped, so choosing never sends the form', () => {
    expect(isEnterOnFormSelect({ key: 'Enter', target: select({}) })).toBe(true);
  });

  it('leaves other keys, other fields and lists outside forms alone', () => {
    expect(isEnterOnFormSelect({ key: ' ', target: select({}) })).toBe(false);
    expect(isEnterOnFormSelect({ key: 'Enter', target: select(null) })).toBe(false);
    const input = { tagName: 'INPUT', form: {} } as unknown as EventTarget;
    expect(isEnterOnFormSelect({ key: 'Enter', target: input })).toBe(false);
    expect(isEnterOnFormSelect({ key: 'Enter', target: null })).toBe(false);
  });

  it('leaves Enter with a modifier, during typing composition or already handled alone', () => {
    expect(isEnterOnFormSelect({ key: 'Enter', metaKey: true, target: select({}) })).toBe(false);
    expect(isEnterOnFormSelect({ key: 'Enter', isComposing: true, target: select({}) })).toBe(
      false,
    );
    expect(isEnterOnFormSelect({ key: 'Enter', defaultPrevented: true, target: select({}) })).toBe(
      false,
    );
  });
});
