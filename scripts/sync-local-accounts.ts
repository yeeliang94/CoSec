/** Applies sample-account passwords edited in .local/ACCOUNTS.md. Run by start.mjs on every start. */
import 'dotenv/config';
import { closeDatabase } from '../src/server/db';
import { localAccountFiles, syncLocalAccounts } from '../src/server/local-accounts';

// A convenience step: a failure here is reported but never stops CoSec from starting.
try {
  const files = localAccountFiles();
  const { changed, problems } = await syncLocalAccounts(files);
  for (const key of changed) console.log(`New password applied for ${key} from ${files.markdown}.`);
  for (const problem of problems) console.warn(`Sign-in list: ${problem}`);
} catch (error) {
  console.warn(`Sign-in list: could not apply edited passwords (${(error as Error).message}).`);
} finally {
  closeDatabase();
}
