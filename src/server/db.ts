import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

// One SQLite file per deployment, on local disk next to the web process and worker.
// Each process holds one write connection and one read-only connection. Writes go through
// `transaction`, which queues them so only one runs per process; across processes SQLite's
// write lock and busy timeout serialise them. The read connection sees committed data only.
// Runtime data belongs to the deployment host, never to Next.js's deployment file trace.
export const databasePath = resolve(
  /* turbopackIgnore: true */ process.env.DATABASE_PATH ?? '.local/cosec.db',
);
const BUSY_TIMEOUT_MS = 5000;

function open(readonly: boolean) {
  const connection = new Database(databasePath, { readonly, timeout: BUSY_TIMEOUT_MS });
  if (!readonly) connection.pragma('journal_mode = WAL');
  connection.pragma('foreign_keys = ON');
  connection.pragma('synchronous = NORMAL');
  // Keep hot pages and temporary sort/group B-trees in memory so low-spec cloud disk I/O stays low.
  // Avoid mmap_size because the SQLite file may sit on networked storage (e.g. Azure Files).
  connection.pragma('cache_size = -16000');
  connection.pragma('temp_store = MEMORY');
  return connection;
}
const MAX_SNAPSHOT_POOL = 4;
type Connections = {
  writer: Database.Database;
  reader: Database.Database;
  snapshotPool: Database.Database[];
  queued: AsyncLocalStorage<true>;
  tail: Promise<unknown>;
};
const globalDb = globalThis as unknown as { cosecSqlite?: Connections };
function connect(): Connections {
  mkdirSync(dirname(databasePath), { recursive: true });
  // The writer opens first so the WAL files exist before the read-only connection needs them.
  const writer = open(false);
  return {
    writer,
    reader: open(true),
    snapshotPool: [],
    queued: new AsyncLocalStorage<true>(),
    tail: Promise.resolve(),
  };
}
export const connections = globalDb.cosecSqlite ?? connect();
if (process.env.NODE_ENV !== 'production') globalDb.cosecSqlite = connections;

/** Monotonic SQLite data version on the read connection; changes whenever any connection commits. */
export function dbDataVersion(): number {
  return connections.reader.pragma('data_version', { simple: true }) as number;
}

/** Read-only. Writes must go through `transaction`; a write here fails immediately. */
export const db = drizzle(connections.reader, { schema });
/**
 * The write connection outside any transaction. Use it only inside `exclusive`, or in scripts
 * and test fixtures that run on their own: a write here while a queued transaction is open
 * would join that transaction.
 */
export const writerDb = drizzle(connections.writer, { schema });
export type Transaction = BetterSQLite3Database<typeof schema>;

// The driver is synchronous, so a second connection waiting for the write lock would block the
// event loop that the lock holder needs to finish. Queuing every write in-process avoids that.
// Queue ownership follows the cached connections across development module reloads.
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  if (connections.queued.getStore())
    throw new Error('A write is already in progress here; pass its `tx` instead.');
  const run = connections.tail.then(() => connections.queued.run(true, fn));
  connections.tail = run.catch(() => undefined);
  return run;
}
/**
 * Runs `fn` in one write transaction (`BEGIN IMMEDIATE`), after any earlier write in this
 * process has finished. Everything `fn` reads through `tx` is current and locked against other
 * writers until commit. Keep slow work (rendering, file I/O) outside.
 */
export function transaction<T>(fn: (tx: Transaction) => Promise<T> | T): Promise<T> {
  if (joined.getStore()) return savepoint(fn);
  return enqueue(async () => {
    connections.writer.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(writerDb);
      connections.writer.exec('COMMIT');
      return result;
    } catch (error) {
      if (connections.writer.inTransaction) connections.writer.exec('ROLLBACK');
      throw error;
    }
  });
}
// Inside `atomically`, each `transaction` call becomes a savepoint of the one open transaction,
// so existing record writers compose into a single all-or-nothing change.
const joined = new AsyncLocalStorage<true>();
let savepoints = 0;
async function savepoint<T>(fn: (tx: Transaction) => Promise<T> | T): Promise<T> {
  const name = `sp_${++savepoints}`;
  connections.writer.exec(`SAVEPOINT ${name}`);
  try {
    const result = await fn(writerDb);
    connections.writer.exec(`RELEASE ${name}`);
    return result;
  } catch (error) {
    if (connections.writer.inTransaction) {
      connections.writer.exec(`ROLLBACK TO ${name}`);
      connections.writer.exec(`RELEASE ${name}`);
    }
    throw error;
  }
}
/**
 * Runs `fn` in one write transaction in which every nested `transaction` call (for example a
 * record writer) joins as a savepoint. Either all of it commits or none of it does. Writers'
 * own checks, audit entries and request keys still run; only the commit is shared.
 */
export function atomically<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return transaction((tx) => joined.run(true, () => fn(tx)));
}

/**
 * Reads one consistent WAL snapshot without reserving the write lock. Borrows a dedicated
 * read-only connection from a small pool so overlapping async callbacks never share a snapshot
 * and repeated calls avoid reopening the database file on every request.
 */
export async function readSnapshot<T>(fn: (tx: Transaction) => Promise<T> | T): Promise<T> {
  const reader = connections.snapshotPool.pop() ?? open(true);
  try {
    reader.exec('BEGIN');
    const result = await fn(drizzle(reader, { schema }));
    reader.exec('COMMIT');
    return result;
  } catch (error) {
    if (reader.inTransaction) reader.exec('ROLLBACK');
    throw error;
  } finally {
    if (connections.snapshotPool.length < MAX_SNAPSHOT_POOL && !reader.inTransaction) {
      connections.snapshotPool.push(reader);
    } else {
      reader.close();
    }
  }
}

/** Runs `fn` with sole use of `writerDb` in autocommit mode, for code that manages its own writes. */
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  return enqueue(fn);
}

export function closeDatabase() {
  for (const pooled of connections.snapshotPool.splice(0)) pooled.close();
  connections.reader.close();
  connections.writer.close();
  delete globalDb.cosecSqlite;
}
