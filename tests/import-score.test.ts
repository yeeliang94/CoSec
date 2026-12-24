import { expect, it } from 'vitest';
import type { Suggestion } from '../src/domain/imports';
import { scoreFolder } from '../src/server/imports/score';
import { openFile } from '../src/server/imports/readers';
import { sampleFolders } from '../scripts/eval-import-samples';

const base = { id: 'S', source: { fileId: 'f', page: 1, quote: 'q' }, use: true };
const company = (key: string, value: string): Suggestion => ({
  ...base,
  kind: 'company',
  key,
  value,
  effectiveDate: null,
});

it('counts facts found, missing and wrong, whatever refs the reader chose', () => {
  const score = scoreFolder(
    {
      folder: 'A',
      facts: ['company name = A Sdn. Bhd.', 'director Tan Mei from 2020-01-01'],
      strays: ['b.docx'],
    },
    [
      company('name', 'A  SDN. BHD.'),
      company('phone', '03'), // not one of the known answers, so not held against it
      {
        ...base,
        kind: 'person',
        ref: 'X9',
        personKind: 'individual',
        fullName: 'Tan Mei',
        values: {},
        effectiveDate: null,
      },
      {
        ...base,
        kind: 'role',
        personRef: 'X9',
        role: 'director',
        startDate: '2020-01-02',
        endDate: null,
        cessation: null,
      },
    ],
  );
  expect(score).toMatchObject({
    found: 1,
    expected: 3,
    missing: ['director Tan Mei from 2020-01-01', "another company's file = b.docx"],
    wrong: ['person Tan Mei', 'director Tan Mei from 2020-01-02'],
  });
});

it('keeps the accuracy samples readable by the app', async () => {
  for (const sample of await sampleFolders())
    for (const [name, bytes] of Object.entries(sample.files)) {
      const kind = name.endsWith('.pdf') ? 'pdf' : name.endsWith('.xlsx') ? 'excel' : 'word';
      const opened = await openFile(kind, name, bytes);
      expect(opened.pages.length).toBeGreaterThan(0);
      if (name.startsWith('Scan')) expect(opened.visual).toEqual([true]);
    }
});
