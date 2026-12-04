/**
 * Keeps the fictional sample accounts in step with the sign-in list the seed writes
 * (ACCOUNTS.md). Someone may edit a password in that file; on the next start that password is
 * applied, and accounts.json (read by the browser tests) is rewritten to match.
 *
 * accounts.json records what was last applied. A line is applied only when it differs from that
 * record, so a password later changed on the Settings page is not undone by an untouched file.
 * Only accounts listed in accounts.json (the ones the seed created) can be changed, so real staff
 * accounts are never touched by the file.
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { databasePath, db, transaction } from './db';
import { account, session, user } from './schema';
import { auditChange } from './resolution/shared';
import { systemActor } from './records/scope';
import { PASSWORD_LIMITS } from './users';

const localAccount = z.object({
  key: z.string(),
  email: z.string(),
  password: z.string(),
  id: z.string(),
});
export type LocalAccount = z.infer<typeof localAccount>;

/**
 * Where a database's sign-in list lives. The default database writes .local/ACCOUNTS.md; any
 * other database writes <name>.ACCOUNTS.md beside itself, so a throwaway database never replaces
 * the main list.
 */
export function localAccountFiles(path = databasePath) {
  const full = resolve(path);
  const isDefault = full === resolve('.local/cosec.db');
  const dir = isDefault ? resolve('.local') : dirname(full);
  const prefix = isDefault ? '' : `${basename(full).replace(/\.db$/i, '')}.`;
  return {
    dir,
    markdown: join(dir, `${prefix}ACCOUNTS.md`),
    json: join(dir, `${prefix}accounts.json`),
  };
}

export function accountsMarkdown(accounts: LocalAccount[]) {
  return (
    '# Fictional local evaluation accounts\n\n' +
    'Independent review is required. Sign out before testing a different account.\n\n' +
    'To change a password, edit it after the dash and restart CoSec. ' +
    `It must be ${PASSWORD_LIMITS.min} to ${PASSWORD_LIMITS.max} characters.\n\n` +
    accounts.map((a) => `- ${a.key}: ${a.email} — ${a.password}`).join('\n') +
    '\n'
  );
}

// "- owner: owner@cosec.local — password". A plain hyphen or en dash also works as the separator.
const LINE = /^-\s*([\w-]+):\s*(\S+@\S+)\s+[—–-]\s+(.*?)\s*$/;

export function parseAccountsMarkdown(text: string) {
  const entries: { key: string; email: string; password: string }[] = [];
  const problems: string[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line.startsWith('-')) return;
    const match = LINE.exec(line);
    // Name the line only: the text after the dash is a password.
    if (!match) problems.push(`Could not read line ${index + 1}. It was skipped.`);
    else entries.push({ key: match[1], email: match[2].toLowerCase(), password: match[3] });
  });
  return { entries, problems };
}

async function readApplied(file: string): Promise<LocalAccount[] | null> {
  try {
    const parsed = z.array(localAccount).safeParse(JSON.parse(await readFile(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Replaces the file in one step, so a failed write never leaves it half written. */
async function saveApplied(file: string, accounts: LocalAccount[]) {
  await writeFile(`${file}.tmp`, JSON.stringify(accounts, null, 2), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

export type SyncResult = { changed: string[]; problems: string[] };

/** Applies edited passwords from the sign-in list. Does nothing when the list is missing. */
export async function syncLocalAccounts(files = localAccountFiles()): Promise<SyncResult> {
  let text: string;
  try {
    text = await readFile(files.markdown, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { changed: [], problems: [] };
    throw error;
  }
  const applied = await readApplied(files.json);
  if (!applied)
    return {
      changed: [],
      problems: [`${basename(files.json)} is missing or unreadable, so no password was changed.`],
    };
  const { entries, problems } = parseAccountsMarkdown(text);
  const changed: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const label = entry.key;
    const index = applied.findIndex((a) => a.email.toLowerCase() === entry.email);
    if (index < 0) {
      problems.push(`${label}: ${entry.email} is not a sample account. It was skipped.`);
      continue;
    }
    if (seen.has(entry.email)) {
      problems.push(`${label}: ${entry.email} is listed twice. Only the first line was used.`);
      continue;
    }
    seen.add(entry.email);
    const previous = applied[index];
    if (entry.password === previous.password) continue;
    const length = entry.password.length;
    if (length < PASSWORD_LIMITS.min || length > PASSWORD_LIMITS.max) {
      problems.push(
        `${label}: the password must be ${PASSWORD_LIMITS.min} to ${PASSWORD_LIMITS.max} ` +
          `characters. The old password still works.`,
      );
      continue;
    }
    const [row] = await db
      .select({ id: user.id })
      .from(user)
      .where(and(eq(user.id, previous.id), eq(user.email, entry.email)));
    if (!row) {
      problems.push(`${label}: no account uses ${entry.email}. It was skipped.`);
      continue;
    }
    const hash = await hashPassword(entry.password);
    await transaction(async (tx) => {
      await tx
        .update(account)
        .set({ password: hash, updatedAt: new Date() })
        .where(and(eq(account.userId, row.id), eq(account.providerId, 'credential')));
      // Same as a password change on the Settings page: anyone signed in must sign in again.
      await tx.delete(session).where(eq(session.userId, row.id));
      await auditChange(tx, systemActor, {
        companyId: null,
        entityType: 'user',
        entityId: row.id,
        action: 'user.password_set_from_file',
        detail: { file: basename(files.markdown) },
      });
    });
    applied[index] = { ...previous, password: entry.password };
    changed.push(label);
    // Record each change as soon as it commits. If a later account fails, this one is not
    // applied again on the next start, where it could undo a password set on the Settings page.
    await saveApplied(files.json, applied);
  }
  return { changed, problems };
}
