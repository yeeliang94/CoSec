import { describe, expect, it } from 'vitest';
import { documentTitle, historyText } from '../src/domain/resolution/history';

describe('resolution History in words', () => {
  it('drops details that only repeat the action', () => {
    expect(historyText('created', 'Case opened.')).toBe('Created');
    expect(historyText('save_answers', 'Saved answers.')).toBe('Saved answers');
    expect(historyText('update_details', 'Updated case details.')).toBe('Changed details');
    expect(historyText('review', 'Approved.')).toBe('Approved');
  });

  it('says wording, never clause, and names the reviewer when known', () => {
    expect(
      historyText('set_selection', "Selected 2 clauses for Directors' written resolution (Board)."),
    ).toBe("Chose the wording: 2 wordings for Directors' written resolution (Board)");
    expect(historyText('send_for_review', 'Sent to Daniel Tan for review.')).toBe(
      'Sent to Daniel Tan for review',
    );
    expect(historyText('send_for_review', 'Sent for review.')).toBe('Sent for review');
  });

  it('reads a generated document with no symbol separators', () => {
    expect(
      historyText('family_created', 'Started document "Directors\' written resolution — Bank".'),
    ).toBe("Generated Word document: Bank (Directors' written resolution)");
    expect(documentTitle('Bank (Board)')).toBe('Bank (Board)');
  });
});
