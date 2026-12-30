import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { and, eq, inArray, lt, or } from 'drizzle-orm';
import { db, transaction } from '../db';
import * as s from '../schema';
import { getSettings } from '../repository';
import { gatewayCaller, gatewayConfig, type ModelCaller } from './gateway';
import { runCompany } from './agent';
import {
  claimRows,
  markReader,
  readerSeenSince,
  releaseAllClaims,
  removeImportFiles,
  saveRow,
  tokensUsedToday,
} from './store';

/**
 * Picks up waiting company folders a few at a time ("Companies read at a time" on Settings) and
 * resumes any whose process stopped mid-read, for example after a restart. Several processes may
 * run this; a claim with a heartbeat keeps each company with one reader. The background worker
 * reads; the web app steps in only while no worker is running (`npm run dev`).
 */
const STALE_MS = 2 * 60_000;
const TICK_MS = 3_000;
const RETENTION_DAYS = 90;
/** An upload nobody started is not waited for as long. */
const UNSTARTED_DAYS = 7;
/** After the gateway refuses the key, address or model, nothing more is tried for this long. */
const SETUP_PAUSE_MS = 5 * 60_000;
/** The web app stands by while a worker has looked for work within this time. */
const WORKER_SEEN_MS = 60_000;

// Kept across development module reloads, so a reload does not forget the runs in progress.
type RunnerState = {
  owner: string;
  running: Map<string, Promise<unknown>>;
  stop: AbortController;
  started: boolean;
  /** The settings that were refused, and until when they are not tried again. */
  refused: { settings: string; until: number } | null;
  kick: (() => void) | null;
};
const holder = globalThis as unknown as { cosecImports?: RunnerState };
const state = (holder.cosecImports ??= {
  owner: `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`,
  running: new Map(),
  stop: new AbortController(),
  started: false,
  refused: null,
  kick: null,
});

/** Whether the process behind a claim is known to have ended: same computer, no such process. */
export function readerGone(claimedBy: string, self = state.owner) {
  const [host, pid] = claimedBy.split(':');
  if (claimedBy === self || host !== hostname() || !/^\d+$/.test(pid ?? '')) return false;
  // An earlier process that had this one's number.
  if (Number(pid) === process.pid) return true;
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return (error as { code?: string }).code === 'ESRCH';
  }
}

export async function tickImports(call?: ModelCaller) {
  const settings = await getSettings();
  const config = gatewayConfig(settings);
  if (!config || state.stop.signal.aborted) return 0;
  const mark = JSON.stringify([config.gatewayUrl, config.model, config.providerHeader]);
  if (state.refused?.settings === mark && state.refused.until > Date.now()) return 0;
  // Nothing is picked up once today's token budget is spent; reading resumes tomorrow.
  if ((await tokensUsedToday()) >= config.dailyTokenLimit) return 0;
  const ids = await claimRows(
    state.owner,
    config.companiesAtOnce,
    new Date(Date.now() - STALE_MS),
    readerGone,
  );
  const caller = call ?? gatewayCaller(config);
  for (const id of ids) {
    if (state.running.has(id)) continue;
    const run = runCompany(id, {
      call: caller,
      config,
      owner: state.owner,
      signal: state.stop.signal,
      onSetupProblem: () => {
        state.refused = { settings: mark, until: Date.now() + SETUP_PAUSE_MS };
      },
    })
      .catch((error) =>
        console.error('Import reader stopped', error instanceof Error ? error.name : 'Unknown'),
      )
      .finally(() => {
        state.running.delete(id);
        // A free place is filled at once rather than on the next look.
        state.kick?.();
      });
    state.running.set(id, run);
  }
  return ids.length;
}
/** Waits for this process's readers; for tests and orderly shutdown. */
export async function settleImports() {
  while (state.running.size) await Promise.all([...state.running.values()]);
}
/** Stops this process's readers; each company goes back in the queue with its progress saved. */
export async function stopImports() {
  state.stop.abort();
  await settleImports();
}

/**
 * Import data holds identity numbers and page quotes. Applied companies drop theirs at apply
 * time; anything older than 90 days, or never started within 7, is removed here with its stored files.
 */
export async function purgeOldImports(now = Date.now()) {
  const before = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000);
  const old = await db
    .select()
    .from(s.imports)
    .where(
      or(
        lt(s.imports.createdAt, before(RETENTION_DAYS)),
        and(eq(s.imports.status, 'Uploading'), lt(s.imports.createdAt, before(UNSTARTED_DAYS))),
      ),
    );
  for (const batch of old) {
    if (batch.data.purgedAt) continue;
    await transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(s.importCompanies)
        .where(inArray(s.importCompanies.importId, [batch.id]));
      for (const r of rows) {
        const row = structuredClone(r.data);
        if (row.status !== 'Applied') row.status = 'Left out';
        row.suggestions = [];
        row.questions = [];
        row.files = row.files.map((f) => ({ ...f, storageKey: '' }));
        await saveRow(tx, row);
      }
      const data = {
        ...batch.data,
        status: 'Finished' as const,
        purgedAt: new Date(now).toISOString(),
        revision: batch.revision + 1,
      };
      await tx
        .update(s.imports)
        .set({ status: 'Finished', revision: data.revision, data })
        .where(inArray(s.imports.id, [batch.id]));
    });
    await removeImportFiles(batch.id);
  }
}

/** Starts looking for work. `standby` reads only while no background worker is running. */
export function startImportRunner({ standby = false } = {}) {
  if (state.started) return;
  state.started = true;
  let lastPurge = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ticking = false;
  const schedule = (ms: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => void tick(), ms);
    timer.unref();
  };
  const tick = async () => {
    if (ticking || state.stop.signal.aborted) return;
    ticking = true;
    try {
      if (standby && (await readerSeenSince(new Date(Date.now() - WORKER_SEEN_MS)))) return;
      if (!standby) await markReader(state.owner);
      await tickImports();
      if (Date.now() - lastPurge > 6 * 60 * 60_000) {
        lastPurge = Date.now();
        await purgeOldImports();
      }
    } catch (error) {
      console.error(
        'Import runner tick failed',
        error instanceof Error ? error.message : 'Unknown',
      );
    } finally {
      ticking = false;
      schedule(TICK_MS);
    }
  };
  state.kick = () => schedule(0);
  // A clean exit hands its companies back; after a crash the next start sees the process is gone.
  process.once('exit', () => {
    try {
      releaseAllClaims(state.owner);
    } catch {
      // The database may already be closed; the claims then go stale instead.
    }
  });
  // The web app gives a worker started beside it time to show up first.
  schedule(standby ? 15_000 : 1_000);
}
