import 'dotenv/config';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { migrate } from './migrate';
import type { ImportSettings } from '../src/domain/imports';

/**
 * Measures how well bulk import reads: three fictional company folders whose answers are known
 * are read by the model set on Settings, then compared fact by fact. It costs tokens, so run it
 * by hand (`npm run eval:import`) after changing the model, the instructions or the readers.
 * It works in its own folder, .local/eval, and only reads the gateway settings from the app.
 */
const home = resolve('.local/eval');
const appDatabase = resolve(process.env.DATABASE_PATH ?? '.local/cosec.db');
rmSync(home, { recursive: true, force: true });
mkdirSync(home, { recursive: true });
process.env.DATABASE_PATH = resolve(home, 'eval.db');
process.env.STORAGE_DIR = resolve(home, 'storage');

function appImportSettings(): Partial<ImportSettings> {
  const source = new Database(appDatabase, { readonly: true });
  try {
    const row = source.prepare("SELECT data FROM settings WHERE id='firm'").get() as
      { data: string } | undefined;
    return (row && JSON.parse(row.data).importSettings) ?? {};
  } finally {
    source.close();
  }
}
const importSettings = appImportSettings();
await migrate(process.env.DATABASE_PATH);

// Imported only now: these open the database named above.
const { closeDatabase, db, writerDb } = await import('../src/server/db');
const s = await import('../src/server/schema');
const { defaultPreferences, defaultSettings } = await import('../src/domain/model');
const { defaultImportSettings } = await import('../src/domain/imports');
const { gatewayProblem } = await import('../src/server/imports/gateway');
const store = await import('../src/server/imports/store');
const { settleImports, tickImports } = await import('../src/server/imports/runner');
const { scoreFolder } = await import('../src/server/imports/score');
const { sampleFolders } = await import('./eval-import-samples');

const settings = { ...defaultImportSettings, ...importSettings };
const problem = gatewayProblem(settings);
if (problem) {
  console.error(`${problem}. Set up bulk import on the Settings page first.`);
  process.exit(1);
}
const actor = {
  id: randomUUID(),
  name: 'Import check',
  email: 'import-check@example.invalid',
  capabilities: ['prepare_job', 'view_identity', 'manage_people'] as (
    'prepare_job' | 'view_identity' | 'manage_people'
  )[],
  companyIds: [],
  preferences: defaultPreferences,
};
await writerDb.insert(s.user).values({
  ...actor,
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  active: true,
});
await writerDb
  .insert(s.settings)
  .values({ id: 'firm', revision: 1, data: { ...defaultSettings, importSettings: settings } });

const samples = await sampleFolders();
const batch = await store.createImport(actor, {
  requestId: randomUUID(),
  name: 'Accuracy check',
  looseFiles: 0,
  folders: samples.map((f) => ({ folder: f.folder, target: { mode: 'new' as const } })),
});
const rows = (await store.getImport(actor, batch.id)).companies;
for (const sample of samples)
  for (const [name, bytes] of Object.entries(sample.files))
    await store.addImportFile(actor, batch.id, {
      rowId: rows.find((r) => r.folder === sample.folder)!.id,
      path: name,
      size: bytes.byteLength,
      file: new File([Buffer.from(bytes)], name),
    });
await store.changeImport(actor, batch.id, { action: 'start' });
const started = Date.now();
console.log(`Reading ${samples.length} folders with ${settings.model}…`);
// Each look picks up whatever has a free place; a company waiting out a fault is left there.
while (await tickImports()) await settleImports();

let found = 0;
let expected = 0;
let wrong = 0;
for (const sample of samples) {
  const row = await store.readRow(rows.find((r) => r.folder === sample.folder)!.id);
  const strays = row.files.filter((f) => f.result === 'Another company').map((f) => f.name);
  const score = scoreFolder(sample, row.suggestions, strays);
  found += score.found;
  expected += score.expected;
  wrong += score.wrong.length;
  console.log(
    `\n${sample.folder}: ${score.found} of ${score.expected} facts, ${row.run.turns} turns, ${row.run.inputTokens + row.run.outputTokens} tokens, ${row.status}${row.run.error ? ` (${row.run.error})` : ''}`,
  );
  for (const fact of score.missing) console.log(`  missing: ${fact}`);
  for (const fact of score.wrong) console.log(`  wrong:   ${fact}`);
}
const [usage] = await db.select().from(s.importUsage);
console.log(
  `\nFound ${found} of ${expected} facts (${Math.round((found / expected) * 100)}%), ${wrong} wrong, ${usage?.tokens ?? 0} tokens, ${Math.round((Date.now() - started) / 1000)} seconds.`,
);
closeDatabase();
