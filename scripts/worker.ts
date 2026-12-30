import 'dotenv/config';
import { pruneRequestRecords } from '../src/server/support';
import { reconcilePendingGenerations } from '../src/server/resolution/generation';
import { startImportRunner, stopImports } from '../src/server/imports/runner';

// Housekeeping sweep, and the bulk import reader: opening large files here keeps the web app
// quick. Each step is idempotent and each company has one reader, so two workers are safe.
let stopping = false;
let timer: ReturnType<typeof setTimeout> | undefined;
async function tick() {
  try {
    await pruneRequestRecords();
    // Generations left Pending by an interrupted render become Failed; orphan files are removed.
    const generations = await reconcilePendingGenerations();
    if (generations.failed > 0)
      console.warn(
        `${new Date().toISOString()} ${generations.failed} interrupted document generation(s) marked failed. Generate the affected documents again.`,
      );
  } catch (error) {
    console.error(
      'Worker sweep failed; it will retry in 60 seconds.',
      error instanceof Error ? error.message : 'Unknown error',
    );
    process.exitCode = 1;
  }
  if (!stopping) timer = setTimeout(() => void tick(), 60_000);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    if (timer) clearTimeout(timer);
    // Companies being read go back in the queue; a slow one is handed back on exit instead.
    const limit = setTimeout(() => process.exit(0), 3_000);
    void stopImports()
      .catch(() => undefined)
      .then(() => {
        clearTimeout(limit);
        process.exit(0);
      });
  });
startImportRunner();
void tick();
