import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { migrate } from '../scripts/migrate';

// A throwaway database of its own, so the shared test database is not touched.
const path = resolve(`.local/test/team-members-${process.pid}-${Date.now()}.db`);
const remove = () =>
  Promise.all(['', '-wal', '-shm'].map((suffix) => rm(path + suffix, { force: true })));
afterAll(remove);

/** Builds a database as it stood before 0007, recorded as migrated, the way db:migrate would. */
async function databaseBefore0007() {
  await mkdir(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  db.exec(
    'CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  );
  const record = db.prepare('INSERT INTO schema_migrations(name, checksum) VALUES (?, ?)');
  for (const name of (await readdir('migrations')).filter((n) => n.endsWith('.sql')).sort()) {
    if (name >= '0007') break;
    const sql = await readFile(`migrations/${name}`, 'utf8');
    for (const statement of sql.split('--> statement-breakpoint').map((t) => t.trim()))
      if (statement) db.exec(statement);
    record.run(name, createHash('sha256').update(sql).digest('hex'));
  }
  record.run('data:0002-upgrade-particulars', 'data-step-v1');
  return db;
}

describe('migration 0007, team members', () => {
  it('keeps everyone in their team and adds each lead to the team they lead', async () => {
    const db = await databaseBefore0007();
    const person = db.prepare(
      "INSERT INTO user (id, name, email, created_at, updated_at, preferences, team_id) VALUES (?, ?, ?, 0, 0, '{}', ?)",
    );
    db.exec(
      "INSERT INTO teams (id, name, created_at, updated_at) VALUES ('t-a', 'Team A', 0, 0), ('t-b', 'Team B', 0, 0)",
    );
    person.run('u-member', 'Member (fictional)', 'member@example.invalid', 't-a');
    person.run('u-lead', 'Lead (fictional)', 'lead@example.invalid', 't-a');
    person.run('u-other', 'Other lead (fictional)', 'other@example.invalid', 't-a');
    // One lead already sits in the team they lead; the other leads a team they were not in.
    db.exec("UPDATE teams SET lead_id = 'u-lead' WHERE id = 't-a'");
    db.exec("UPDATE teams SET lead_id = 'u-other' WHERE id = 't-b'");
    db.close();

    await migrate(path);
    const after = new Database(path);
    const members = after
      .prepare('SELECT team_id AS team, user_id AS user FROM team_members ORDER BY 1, 2')
      .all();
    const columns = after
      .prepare("SELECT name FROM pragma_table_info('user')")
      .all()
      .map((c) => (c as { name: string }).name);
    after.close();
    expect(members).toEqual([
      { team: 't-a', user: 'u-lead' },
      { team: 't-a', user: 'u-member' },
      { team: 't-a', user: 'u-other' },
      { team: 't-b', user: 'u-other' },
    ]);
    expect(columns).not.toContain('team_id');
  });
});
