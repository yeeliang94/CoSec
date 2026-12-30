import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { DomainError } from '../domain/access';

/**
 * Opens uploaded Word, Excel and PDF files in a thread that can be ended. The libraries that read
 * them have no limits of their own, so a small crafted file could otherwise use up the server's
 * memory or stop it answering anyone.
 */
type Results = {
  pdf: string[];
  word: string;
  excel: string[];
  wordHtml: { html: string; pictures: boolean };
  pdfPages: { data: Uint8Array; to: number };
};
export type ParseLimits = {
  ms: number;
  heapMb: number;
  growthMb: number;
  /** Someone is waiting for this file on screen, so it is refused when the line is long. */
  onScreen?: boolean;
};
const LIMITS: ParseLimits = { ms: 120_000, heapMb: 768, growthMb: 1536 };
const CHECK_MS = 100;
/** Files open at the same time in this process; the rest wait their turn. */
const MAX_AT_ONCE = 2;
/** Each file in line is held in memory. */
const MAX_WAITING = 40;

/** `reason` can be shown to a person; null means the file is simply unreadable. */
export class ParseProblem extends Error {
  constructor(readonly reason: string | null) {
    super(reason ?? 'The file could not be read.');
  }
}

let open = 0;
const waiting: (() => void)[] = [];
/**
 * Refuses a file someone is waiting for on screen when the line is long, before any work on it.
 * `onScreen` checks again on joining the line. Imports do not ask: they read few files at once and
 * must wait their turn, or a good file would be listed as unreadable.
 */
export function assertParserFree() {
  if (waiting.length >= MAX_WAITING)
    throw new DomainError('The app is busy reading other files. Try again shortly.', 'BUSY', 503);
}
async function turn<T>(work: () => Promise<T>, onScreen = false): Promise<T> {
  if (open >= MAX_AT_ONCE) {
    if (onScreen) assertParserFree();
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else open++;
  try {
    return await work();
  } finally {
    // The place passes straight to the next in line, so `open` stays as it is.
    const next = waiting.shift();
    if (next) next();
    else open--;
  }
}

export function parseFile<K extends keyof Results>(
  kind: K,
  bytes: Uint8Array,
  options: Record<string, unknown> = {},
  given: Partial<ParseLimits> = {},
): Promise<Results[K]> {
  const limits = { ...LIMITS, ...given };
  return turn(
    () =>
      new Promise((resolve, reject) => {
        const worker = new Worker(
          path.resolve(/* turbopackIgnore: true */ 'src/server/parse-worker.mjs'),
          {
            workerData: { kind, bytes, options },
            resourceLimits: { maxOldGenerationSizeMb: limits.heapMb },
            // The file's reader needs no secrets.
            env: process.env.NODE_ENV ? { NODE_ENV: process.env.NODE_ENV } : {},
            execArgv: [],
            stdout: true,
            stderr: true,
          },
        );
        const before = process.memoryUsage.rss();
        const started = Date.now();
        let finished = false;
        const finish = (act: () => void) => {
          // Ending the thread also makes it report that it ended.
          if (finished) return;
          finished = true;
          clearInterval(watch);
          // The place is given up only once the thread and its memory are gone.
          void worker.terminate().finally(act);
        };
        const refuse = (reason: string | null) => finish(() => reject(new ParseProblem(reason)));
        // The heap limit does not cover unpacked data held in buffers, so memory is watched too.
        const watch = setInterval(() => {
          if (Date.now() - started > limits.ms) refuse('the file took too long to read');
          else if (process.memoryUsage.rss() - before > limits.growthMb * 1024 * 1024)
            refuse('the file needs too much memory to read');
        }, CHECK_MS);
        worker.once('message', (m: { value?: Results[K]; problem?: string | null }) =>
          m.value !== undefined
            ? finish(() => resolve(m.value as Results[K]))
            : refuse(m.problem ?? null),
        );
        worker.once('error', (error: { code?: string }) =>
          refuse(
            error.code === 'ERR_WORKER_OUT_OF_MEMORY'
              ? 'the file needs too much memory to read'
              : null,
          ),
        );
        worker.once('exit', () => refuse(null));
      }),
    limits.onScreen,
  );
}
