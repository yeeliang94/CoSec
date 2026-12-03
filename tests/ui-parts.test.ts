import { describe, expect, it } from 'vitest';
import {
  chooseSide,
  listboxKey,
  typeaheadMatch,
  type ListboxOption,
} from '../src/components/ui/listbox';
import { dayHeading, dayKey, groupByDay, timeOfDay } from '../src/components/ui/day-groups';
import { acceptsFile, fileSize, showMoreText } from '../src/components/ui/list-logic';

const options: ListboxOption[] = [
  { value: 'a', label: 'Allotment' },
  { value: 'b', label: 'Buy-back', disabled: true },
  { value: 'c', label: 'Charge' },
  { value: 'd', label: 'Change of name' },
  { value: 't', label: 'Transfer' },
];
const closed = { open: false, active: -1, selected: 2 };
const open = (active: number) => ({ open: true, active, selected: 2 });

describe('Dropdown keys', () => {
  it('opens on Down, Up, Enter and Space, on the chosen row', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter', ' '])
      expect(listboxKey(key, closed, options)).toEqual({
        action: { type: 'open', active: 2 },
        preventDefault: true,
      });
  });

  it('moves with arrows, skipping rows that are off, and stops at the ends', () => {
    expect(listboxKey('ArrowDown', open(0), options).action).toEqual({ type: 'move', active: 2 });
    expect(listboxKey('ArrowUp', open(2), options).action).toEqual({ type: 'move', active: 0 });
    expect(listboxKey('ArrowDown', open(4), options).action).toEqual({ type: 'move', active: 4 });
    expect(listboxKey('Home', open(3), options).action).toEqual({ type: 'move', active: 0 });
    expect(listboxKey('End', open(0), options).action).toEqual({ type: 'move', active: 4 });
  });

  it('chooses with Enter or Space and never lets the key reach the form', () => {
    for (const key of ['Enter', ' ']) {
      const result = listboxKey(key, open(3), options);
      expect(result.action).toEqual({ type: 'choose', index: 3 });
      expect(result.preventDefault).toBe(true);
    }
    expect(listboxKey('Enter', open(1), options).action).toEqual({ type: 'close' });
  });

  it('closes on Escape, and on Tab lets focus move on', () => {
    expect(listboxKey('Escape', open(3), options)).toEqual({
      action: { type: 'close' },
      preventDefault: true,
    });
    expect(listboxKey('Tab', open(3), options)).toEqual({
      action: { type: 'close-and-leave' },
      preventDefault: false,
    });
    expect(listboxKey('Escape', closed, options).preventDefault).toBe(false);
    expect(listboxKey('Tab', closed, options).preventDefault).toBe(false);
  });

  it('passes typed letters to the typeahead and leaves shortcuts alone', () => {
    expect(listboxKey('t', open(0), options).action).toEqual({ type: 'type', char: 't' });
    expect(listboxKey('t', closed, options).action).toEqual({ type: 'type', char: 't' });
    expect(listboxKey('a', open(0), options, { meta: true }).action).toEqual({ type: 'none' });
  });
});

describe('Dropdown typeahead', () => {
  it('jumps to the next label starting with the letters, wrapping and skipping rows that are off', () => {
    expect(typeaheadMatch(options, 't', 0)).toBe(4);
    expect(typeaheadMatch(options, 'b', 0)).toBe(-1);
    expect(typeaheadMatch(options, 'c', 2)).toBe(3);
    expect(typeaheadMatch(options, 'c', 3)).toBe(2);
    expect(typeaheadMatch(options, 'a', -1)).toBe(0);
  });

  it('refines on more letters and cycles on a repeated letter', () => {
    expect(typeaheadMatch(options, 'cha', 2)).toBe(2);
    expect(typeaheadMatch(options, 'chan', 2)).toBe(3);
    expect(typeaheadMatch(options, 'cc', 2)).toBe(3);
  });
});

describe('Floating list side', () => {
  it('opens below unless there is no room there and more room above', () => {
    expect(chooseSide({ top: 100, bottom: 136 }, 200, 800)).toBe('bottom');
    expect(chooseSide({ top: 700, bottom: 736 }, 200, 800)).toBe('top');
    expect(chooseSide({ top: 60, bottom: 96 }, 900, 800)).toBe('bottom');
  });
});

describe('Long logs grouped by day', () => {
  const now = new Date('2026-12-02T03:00:00Z'); // 11:00 in Kuala Lumpur
  it('names today and yesterday, in Kuala Lumpur days', () => {
    expect(dayKey('2026-12-01T17:30:00Z')).toBe('2026-12-02');
    expect(dayHeading('2026-12-02', now)).toBe('Today, 2 Dec 2026');
    expect(dayHeading('2026-12-01', now)).toBe('Yesterday, 1 Dec 2026');
    expect(dayHeading('2026-11-28', now)).toBe('28 Nov 2026');
    expect(timeOfDay('2026-12-01T17:30:00Z')).toBe('01:30');
  });

  it('keeps the list order and puts undated entries last', () => {
    const rows = [
      { id: 1, at: '2026-12-02T02:00:00Z' },
      { id: 2, at: null },
      { id: 3, at: '2026-12-01T10:00:00Z' },
      { id: 4, at: '2026-12-01T16:30:00Z' },
      { id: 5, at: '2026-11-28T09:00:00Z' },
    ];
    const groups = groupByDay(rows, (row) => row.at, now);
    expect(groups.map((g) => [g.heading, g.items.map((r) => r.id)])).toEqual([
      ['Today, 2 Dec 2026', [1, 4]],
      ['Yesterday, 1 Dec 2026', [3]],
      ['28 Nov 2026', [5]],
      ['No date', [2]],
    ]);
  });
});

describe('Long lists and files', () => {
  it('counts what is shown and offers the next step', () => {
    expect(showMoreText(50, 312, 'people')).toEqual({
      count: '50 of 312 people',
      more: 'Show 50 more',
    });
    expect(showMoreText(300, 312, 'people').more).toBe('Show 12 more');
    expect(showMoreText(400, 312, 'people')).toEqual({ count: '312 of 312 people', more: null });
  });

  it('checks a dropped file against the accept list', () => {
    const pdf = { name: 'Signed copy.PDF', type: 'application/pdf' };
    expect(acceptsFile('.pdf,.png', pdf)).toBe(true);
    expect(acceptsFile('image/*', pdf)).toBe(false);
    expect(acceptsFile('image/*', { name: 'scan.jpg', type: 'image/jpeg' })).toBe(true);
    expect(acceptsFile('application/pdf', pdf)).toBe(true);
    expect(acceptsFile('', pdf)).toBe(true);
    expect(fileSize(84 * 1024)).toBe('84 KB');
    expect(fileSize(2.4 * 1024 * 1024)).toBe('2.4 MB');
  });
});
