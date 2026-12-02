import { describe, expect, it } from 'vitest';
import { initialDesignation } from '@/components/returns/appointment-edit';
import {
  downloadBlockedReason,
  overdueText,
  readableDate,
  toFixText,
} from '@/components/returns/display';

describe('readable dates on the annual return screens', () => {
  it('reads mTool and ISO dates as "15 Jan 2027"', () => {
    expect(readableDate('15/01/2027')).toBe('15 Jan 2027');
    expect(readableDate('2027-01-15')).toBe('15 Jan 2027');
    expect(readableDate('2026-09-05')).toBe('5 Sep 2026');
  });

  it('leaves other values alone and keeps empty values empty', () => {
    expect(readableDate('Aster Advisory Sdn. Bhd.')).toBe('Aster Advisory Sdn. Bhd.');
    expect(readableDate('202001012345')).toBe('202001012345');
    expect(readableDate('2027')).toBe('2027');
    expect(readableDate('45/13/2027')).toBe('45/13/2027');
    expect(readableDate('')).toBe('');
    expect(readableDate(null)).toBe('');
  });
});

describe('overdue text', () => {
  it('counts the days past the due date', () => {
    expect(overdueText('2026-11-30', '2026-12-02')).toBe('2 days');
    expect(overdueText('2026-12-01', '2026-12-02')).toBe('1 day');
    expect(overdueText('2026-03-03', '2026-12-02')).toBe('274 days');
  });

  it('is empty on and before the due date', () => {
    expect(overdueText('2026-12-02', '2026-12-02')).toBe('');
    expect(overdueText('2027-01-15', '2026-12-02')).toBe('');
  });
});

describe('problem counts', () => {
  it('starts a list of problems as a count', () => {
    expect(toFixText(7)).toBe('7 to fix');
  });
});

describe('why Download Excel is off', () => {
  it('names the first thing to do', () => {
    expect(downloadBlockedReason({ hasBlank: false, differences: 0, blockers: 2 })).toBe(
      'Upload the blank workbook from mTool first',
    );
    expect(downloadBlockedReason({ hasBlank: true, differences: 7, blockers: 0 })).toBe(
      'Upload a blank workbook that matches this return first',
    );
    expect(downloadBlockedReason({ hasBlank: true, differences: 0, blockers: 1 })).toBe(
      'Fix the 1 problem above first',
    );
    expect(downloadBlockedReason({ hasBlank: true, differences: 0, blockers: 3 })).toBe(
      'Fix the 3 problems above first',
    );
  });

  it('is null when the workbook can be made', () => {
    expect(downloadBlockedReason({ hasBlank: true, differences: 0, blockers: 0 })).toBeNull();
  });
});

describe('record designation starts empty', () => {
  it('offers no designation that is only recorded from after the return date', () => {
    const relationship = {
      appointment: { designation: 'Director', alternateTo: null, nominee: false },
      appointmentHistory: [
        { from: '2027-03-01', designation: 'Director', alternateTo: null, nominee: false },
      ],
    } as never;
    expect(initialDesignation(relationship, '2027-01-15')).toBe('');
    expect(initialDesignation(relationship, '2027-06-01')).toBe('Director');
  });
});
