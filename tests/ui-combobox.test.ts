import { describe, expect, it } from 'vitest';
import {
  exactUnique,
  filterOptions,
  initialActive,
  pickOnLeave,
  searchKey,
  settleQuery,
} from '@/components/ui/combobox-logic';
import { NEW_PERSON, pickFromValue, pickValue } from '@/components/person-field';

const people = [
  { value: 'p1', label: 'Aina Binti Ali', match: 'Aina Binti Ali' },
  { value: 'p2', label: 'Tan Wei', match: 'Tan Wei', note: 'ref 000002' },
  { value: 'p3', label: 'Tan Wei', match: 'Tan Wei', note: 'ref 000003' },
  { value: 'p4', label: 'Lee Tan Ming', match: 'Lee Tan Ming' },
];
const all = (query: string) => ({ query, options: filterOptions(people, query), complete: true });

describe('searchable dropdown filtering', () => {
  it('keeps every option for an empty search', () => {
    expect(filterOptions(people, '  ').map((o) => o.value)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('matches every typed word in any order, ignoring case and spaces', () => {
    expect(filterOptions(people, 'ali  AINA').map((o) => o.value)).toEqual(['p1']);
    expect(filterOptions(people, 'nobody')).toEqual([]);
  });

  it('puts names that start with the typed text first', () => {
    expect(filterOptions(people, 'tan').map((o) => o.value)).toEqual(['p2', 'p3', 'p4']);
    expect(filterOptions(people, 'ming').map((o) => o.value)).toEqual(['p4']);
  });

  it('also searches hidden keywords', () => {
    const codes = [{ value: '62010', label: '62010', keywords: 'Computer programming' }];
    expect(filterOptions(codes, 'programming')).toHaveLength(1);
  });
});

describe('searchable dropdown selection', () => {
  it('finds the one exact name, never namesakes', () => {
    expect(exactUnique(people, ' aina binti ali ')?.value).toBe('p1');
    expect(exactUnique(people, 'Tan Wei')).toBeUndefined();
    expect(exactUnique(people, 'Aina')).toBeUndefined();
  });

  it('settles only on the answer for exactly the typed text, and a complete one', () => {
    expect(settleQuery(all('Aina Binti Ali'), 'aina binti ali')?.value).toBe('p1');
    expect(settleQuery({ ...all('Aina'), query: 'Aina' }, 'Aina Binti Ali')).toBeUndefined();
    expect(settleQuery({ ...all('Aina Binti Ali'), complete: false }, 'Aina Binti Ali')).toBe(
      undefined,
    );
    expect(settleQuery(null, 'Aina Binti Ali')).toBeUndefined();
  });

  it('on leaving, takes the exact match, else the new row unless namesakes exist', () => {
    const create = { value: 'new:x', label: 'Someone new' };
    expect(pickOnLeave(all('Aina Binti Ali'), 'Aina Binti Ali', create)?.value).toBe('p1');
    expect(pickOnLeave(all('Lee Mei'), 'Lee Mei', create)?.value).toBe('new:x');
    expect(pickOnLeave(all('Tan Wei'), 'Tan Wei', create)).toBeUndefined();
    expect(pickOnLeave(all('Lee Mei'), 'Lee Mei')).toBeUndefined();
    // An answer for older text proves nothing yet.
    expect(pickOnLeave(all('Lee'), 'Lee Mei', create)).toBeUndefined();
  });

  it('puts the arrow keys on the exact match, else the first enabled row', () => {
    expect(initialActive(people, 'Lee Tan Ming')).toBe(3);
    expect(initialActive([{ value: 'a', label: 'A', disabled: true }, ...people], '')).toBe(1);
    expect(initialActive([], 'x')).toBe(-1);
  });
});

describe('searchable dropdown keys', () => {
  const state = { active: 0, selected: -1 };
  it('lets letters and Space type into the search', () => {
    expect(searchKey('a', state, people).action.type).toBe('none');
    expect(searchKey(' ', state, people).action.type).toBe('none');
  });

  it('moves, chooses and closes like the Dropdown', () => {
    expect(searchKey('ArrowDown', state, people).action).toEqual({ type: 'move', active: 1 });
    expect(searchKey('End', state, people).action).toEqual({ type: 'move', active: 3 });
    expect(searchKey('Enter', state, people)).toEqual({
      action: { type: 'choose', index: 0 },
      preventDefault: true,
    });
    expect(searchKey('Escape', state, people).action.type).toBe('close');
    expect(searchKey('Tab', state, people)).toEqual({
      action: { type: 'close-and-leave' },
      preventDefault: false,
    });
  });

  it('leaves Shift+Home and Shift+End to select text', () => {
    expect(searchKey('Home', state, people, { shift: true }).action.type).toBe('none');
  });
});

describe('person field picks', () => {
  const list = [{ id: 'p1', fullName: 'Aina Binti Ali' }];
  it('round-trips an existing person and someone new', () => {
    expect(pickFromValue('p1', list)).toEqual({ name: 'Aina Binti Ali', choice: 'p1' });
    const fresh = pickFromValue('new:Lee Mei', list);
    expect(fresh).toEqual({ name: 'Lee Mei', choice: NEW_PERSON });
    expect(pickValue(fresh)).toBe('new:Lee Mei');
    expect(pickFromValue('', list)).toEqual({ name: '', choice: '' });
  });
});
