import { defaultImportSettings, type ImportSettings } from '../../domain/imports';
import type { Settings } from '../../domain/model';

/**
 * An OpenAI-compatible model gateway (for example LiteLLM), called through the OpenAI Responses API.
 * There is no fallback: without a gateway address, model name and key, bulk import is off.
 * Proxy and certificates come from the process: start.mjs sets NODE_USE_ENV_PROXY so fetch
 * honours HTTPS_PROXY, and --use-system-ca so the operating system's certificates are trusted.
 */
export type GatewayConfig = ImportSettings & { apiKey: string };

export function importSettingsOf(settings: Settings): ImportSettings {
  return { ...defaultImportSettings, ...(settings.importSettings ?? {}) };
}
/**
 * One spelling of a gateway address, so two ways of writing it compare equal. Null when it is not
 * an address a key may be sent to: https only, except on this computer, and nothing after the path.
 */
export function gatewayAddress(value: string): string | null {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || /[?#]/.test(url.href)) return null;
  return url.href.replace(/\/+$/, '');
}
/**
 * Whether the person who runs the server allows this address. The list is in .env beside the key,
 * not on the Settings page: an administrator who could edit it could have the key sent anywhere.
 * With no list, no address is allowed.
 */
export function gatewayApproved(
  value: string,
  approved: string = process.env.AI_GATEWAY_ADDRESSES ?? '',
): boolean {
  const address = gatewayAddress(value);
  return (
    address !== null &&
    approved.split(/[\s,]+/).some((entry) => entry !== '' && gatewayAddress(entry) === address)
  );
}
/**
 * What bulk import still needs before it can run, in the order a person sets it up. The model
 * name is asked for only once a gateway is set: Settings will not save a gateway without one.
 */
export function missingSetup(
  settings: ImportSettings,
  key: string | undefined = process.env.OPENAI_API_KEY,
): string[] {
  const missing: string[] = [];
  if (!settings.gatewayUrl) missing.push('Gateway address');
  else if (!settings.model) missing.push('Model name');
  if (!key) missing.push('API key');
  return missing;
}
/** "Gateway address and API key not set": every missing item in one short line. */
export function setupSentence(missing: string[]): string {
  const [first, ...rest] = missing.map((item, i) =>
    i === 0 || item.startsWith('API') ? item : item[0].toLowerCase() + item.slice(1),
  );
  const items = rest.length
    ? `${[first, ...rest.slice(0, -1)].join(', ')} and ${rest.at(-1)}`
    : first;
  return `${items} not set`;
}
/** Why bulk import is off, or null when it can run. */
export function gatewayProblem(settings: ImportSettings): string | null {
  const missing = missingSetup(settings);
  if (missing.length) return setupSentence(missing);
  return gatewayApproved(settings.gatewayUrl) ? null : 'Gateway address not approved';
}
export function gatewayConfig(settings: Settings): GatewayConfig | null {
  const values = importSettingsOf(settings);
  if (gatewayProblem(values)) return null;
  return { ...values, apiKey: process.env.OPENAI_API_KEY! };
}

/**
 * Why a call failed, so the reader can choose what to do next:
 * setup: the address, model or key is wrong, so every company would fail the same way;
 * rejected: this request was refused (too large, or a page the model cannot take);
 * busy: the gateway is down, slow or answered with nothing usable; worth another try;
 * stopped: the app itself cancelled the call.
 */
export type GatewayFailure = 'setup' | 'rejected' | 'busy' | 'stopped';
export class GatewayError extends Error {
  constructor(
    message: string,
    readonly failure: GatewayFailure,
    readonly status: number | null = null,
    /** How long the gateway asked to be left alone, when it said. */
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }
  get retryable() {
    return this.failure === 'busy';
  }
}

export type ModelItem = Record<string, unknown> & { type: string };
export type ModelReply = {
  output: ModelItem[];
  usage: { inputTokens: number; outputTokens: number };
};
export type ModelRequest = {
  instructions?: string;
  input: unknown[];
  tools?: unknown[];
  maxOutputTokens?: number;
  /** Extra reply parts to ask for, such as the encrypted reasoning a later turn sends back. */
  include?: string[];
  /** A connection check: any reply that did not fail will do, even one cut short. */
  anyReply?: boolean;
  signal?: AbortSignal;
};
/** One model call. Replaced in tests by a scripted model. */
export type ModelCaller = (request: ModelRequest) => Promise<ModelReply>;

const RETRY_STATUS = new Set([408, 409, 425, 429]);
const DELAYS_MS = [2000, 5000, 10000];
const ATTEMPT_TIMEOUT_MS = 180_000;
/** A gateway may ask for a longer wait with Retry-After; longer than this is left to a later run. */
const MAX_RETRY_AFTER_MS = 60_000;

function failureOf(status: number): GatewayFailure {
  if (status === 401 || status === 403 || status === 404) return 'setup';
  return RETRY_STATUS.has(status) || status >= 500 ? 'busy' : 'rejected';
}
function statusMessage(status: number) {
  if (status === 401 || status === 403) return 'The gateway refused the key. Check OPENAI_API_KEY.';
  if (status === 404) return 'The gateway address or model name was not found. Check Settings.';
  if (status === 413) return 'A file was too large for the gateway.';
  if (status === 429) return 'The gateway is busy or a usage limit was reached.';
  if (status >= 500) return 'The gateway had a problem answering.';
  return `The gateway did not accept the request (status ${status}).`;
}
/** Retry-After as milliseconds: a number of seconds, or a date. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new GatewayError('Stopped.', 'stopped'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });

type ReplyBody = {
  status?: string;
  output?: ModelItem[];
  usage?: { input_tokens?: number; output_tokens?: number };
};
const MAX_REPLY_BYTES = 20 * 1024 * 1024;
async function replyBody(response: Response) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_REPLY_BYTES)
      throw new GatewayError('The gateway sent a reply the app could not read.', 'rejected');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
/** Tokens used. A gateway that does not say is counted by size, so the limits still hold. */
const tokens = (stated: unknown, chars: number) =>
  typeof stated === 'number' && Number.isFinite(stated) && stated >= 0
    ? Math.ceil(stated)
    : Math.ceil(chars / 4);
/** A 200 reply still has to hold an answer: a failed or empty response is not one. */
function readReply(json: ReplyBody | null, anyReply: boolean, sentChars: number): ModelReply {
  if (!json || typeof json !== 'object' || !Array.isArray(json.output))
    throw new GatewayError('The gateway sent a reply the app could not read.', 'busy');
  const usable = json.output.some((i) => i.type === 'function_call' || i.type === 'message');
  if (json.status === 'failed' || json.status === 'cancelled' || !(usable || anyReply))
    throw new GatewayError('The model did not finish its answer.', 'busy');
  // A cut-off answer can end in the middle of a tool call; only complete items are used.
  const output =
    json.status === 'incomplete'
      ? json.output.filter((i) => i.type !== 'function_call' || i.status !== 'incomplete')
      : json.output;
  if (!anyReply && !output.some((i) => i.type === 'function_call' || i.type === 'message'))
    throw new GatewayError('The model did not finish its answer.', 'busy');
  return {
    output,
    usage: {
      inputTokens: tokens(json.usage?.input_tokens, sentChars),
      outputTokens: tokens(json.usage?.output_tokens, JSON.stringify(json.output).length),
    },
  };
}

/** Calls the gateway's Responses endpoint, retrying dropped connections and busy replies. */
export function gatewayCaller(config: GatewayConfig, delays = DELAYS_MS): ModelCaller {
  const url = gatewayAddress(config.gatewayUrl) + '/responses';
  return async (request) => {
    const body = JSON.stringify({
      model: config.model,
      ...(request.instructions ? { instructions: request.instructions } : {}),
      input: request.input,
      ...(request.tools?.length ? { tools: request.tools, tool_choice: 'auto' } : {}),
      ...(request.maxOutputTokens ? { max_output_tokens: request.maxOutputTokens } : {}),
      ...(request.include?.length ? { include: request.include } : {}),
      // Nothing is kept by the provider; every call sends what the model needs.
      store: false,
    });
    const headers: Record<string, string> = {
      authorization: `Bearer ${config.apiKey}`,
      'content-type': 'application/json',
      ...(config.providerHeader ? { 'custom-llm-provider': config.providerHeader } : {}),
    };
    let last: GatewayError | null = null;
    let wait = 0;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      if (attempt > 0) await sleep(Math.max(delays[attempt - 1], wait), request.signal);
      wait = 0;
      const signals = [AbortSignal.timeout(ATTEMPT_TIMEOUT_MS)];
      if (request.signal) signals.push(request.signal);
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.any(signals),
          // Followed, a redirect would send client documents to an address nobody chose.
          redirect: 'manual',
        });
        if (response.status >= 300 && response.status < 400)
          throw new GatewayError(
            'The gateway sent the request to another address. Check Settings.',
            'setup',
            response.status,
          );
        // The body is read inside the same try: a connection can drop halfway through it.
        if (response.ok)
          return readReply(
            JSON.parse(await replyBody(response)) as ReplyBody,
            request.anyReply ?? false,
            body.length,
          );
        const asked = retryAfterMs(response.headers.get('retry-after'));
        last = new GatewayError(
          statusMessage(response.status),
          failureOf(response.status),
          response.status,
          asked,
        );
        wait = asked ?? 0;
        await response.body?.cancel().catch(() => undefined);
        if (!last.retryable || wait > MAX_RETRY_AFTER_MS) break;
      } catch (error) {
        if (request.signal?.aborted) throw new GatewayError('Stopped.', 'stopped');
        if (error instanceof GatewayError) {
          last = error;
          if (!error.retryable) break;
          continue;
        }
        const name = error instanceof Error ? error.name : '';
        last = new GatewayError(
          error instanceof SyntaxError
            ? 'The gateway sent a reply the app could not read.'
            : name === 'TimeoutError'
              ? 'The gateway took too long to answer.'
              : 'The gateway could not be reached. Check the address, proxy and certificates.',
          'busy',
        );
      }
    }
    throw last ?? new GatewayError('The gateway could not be reached.', 'busy');
  };
}

/** The text of a reply's message items. */
export function replyText(output: ModelItem[]) {
  return output
    .filter((item) => item.type === 'message')
    .flatMap((item) => (item.content as { type: string; text?: string }[] | undefined) ?? [])
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text ?? '')
    .join('');
}

/**
 * Sends one tiny request, so a wrong address, key, model, proxy or certificate shows up here
 * rather than in the middle of an import. It avoids the gateway's /health, which costs tokens.
 */
export async function checkConnection(config: GatewayConfig, call = gatewayCaller(config)) {
  const started = Date.now();
  const reply = await call({
    input: [{ role: 'user', content: 'Reply with the single word OK.' }],
    maxOutputTokens: 16,
    anyReply: true,
  });
  return {
    ok: true as const,
    seconds: Math.round((Date.now() - started) / 100) / 10,
    reply: replyText(reply.output).slice(0, 40),
  };
}
