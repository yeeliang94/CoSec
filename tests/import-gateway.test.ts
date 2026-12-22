import { afterEach, expect, it } from 'vitest';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultImportSettings } from '../src/domain/imports';
import {
  checkConnection,
  gatewayCaller,
  GatewayError,
  retryAfterMs,
} from '../src/server/imports/gateway';

let server: Server | undefined;
afterEach(() => server?.close());
/** A gateway that answers each call with the next step. Returns a caller and the calls made. */
async function gateway(...steps: ((res: ServerResponse) => void)[]) {
  const bodies: Record<string, unknown>[] = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      bodies.push(JSON.parse(body));
      steps[Math.min(bodies.length, steps.length) - 1](res);
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const config = {
    ...defaultImportSettings,
    gatewayUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    model: 'm',
    apiKey: 'k',
  };
  return { call: gatewayCaller(config, [1, 1, 1]), config, bodies };
}
const json =
  (body: unknown, status = 200, headers = {}) =>
  (res: ServerResponse) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  };
const message = { type: 'message', content: [{ type: 'output_text', text: 'OK' }] };
const good = json({ status: 'completed', output: [message], usage: { input_tokens: 3 } });
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (e: GatewayError) => [e.failure, e.status],
  );

it('tries again after a failed or empty reply, a web page, and a dropped body', async () => {
  const { call, bodies } = await gateway(
    json({ status: 'failed', output: [], error: { code: 'server_error' } }),
    (res) => res.end('<html>Sign in</html>'),
    (res) => {
      res.writeHead(200, { 'content-length': '500' });
      res.write('{"output":');
      setTimeout(() => res.destroy(), 5);
    },
    good,
  );
  expect((await call({ input: [] })).usage.inputTokens).toBe(3);
  expect(bodies).toHaveLength(4);
});

it('never passes an empty or failed reply on as an answer', async () => {
  const reasoningOnly = json({ status: 'incomplete', output: [{ type: 'reasoning' }] });
  const { call } = await gateway(reasoningOnly);
  expect(await failure(call({ input: [] }))).toEqual(['busy', null]);
});

it('drops the tool call a cut-off reply ends in the middle of', async () => {
  const { call } = await gateway(
    json({
      status: 'incomplete',
      output: [
        { type: 'function_call', status: 'completed', name: 'a' },
        { type: 'function_call', status: 'incomplete', name: 'b' },
      ],
    }),
  );
  expect((await call({ input: [] })).output.map((o) => o.name)).toEqual(['a']);
});

it('tells setup, refused and busy replies apart, retrying only busy ones', async () => {
  for (const [status, kind, calls] of [
    [401, 'setup', 1],
    [404, 'setup', 1],
    [400, 'rejected', 1],
    [413, 'rejected', 1],
    [503, 'busy', 4],
  ] as const) {
    const { call, bodies } = await gateway(json({}, status));
    expect(await failure(call({ input: [] }))).toEqual([kind, status]);
    expect(bodies).toHaveLength(calls);
    server!.close();
  }
});

it('waits as long as the gateway asks, and leaves a long wait to a later run', async () => {
  expect(retryAfterMs('2')).toBe(2000);
  expect(retryAfterMs('Thu, 01 Jan 2026 00:00:10 GMT', Date.UTC(2026, 0, 1))).toBe(10_000);
  expect(retryAfterMs('soon')).toBeNull();
  const short = await gateway(json({}, 429, { 'retry-after': '0.2' }), good);
  const started = Date.now();
  await short.call({ input: [] });
  expect(Date.now() - started).toBeGreaterThanOrEqual(190);
  server!.close();
  const long = await gateway(json({}, 429, { 'retry-after': '3600' }), good);
  expect(await failure(long.call({ input: [] }))).toEqual(['busy', 429]);
  expect(long.bodies).toHaveLength(1);
  // The wait asked for goes with the failure, for the run that comes later.
  server!.close();
  const told = await gateway(json({}, 429, { 'retry-after': '3600' }));
  await expect(told.call({ input: [] })).rejects.toMatchObject({ retryAfterMs: 3_600_000 });
});

it('stops at once when the app cancels the call', async () => {
  const { call } = await gateway(() => undefined);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 20);
  expect(await failure(call({ input: [], signal: stop.signal }))).toEqual(['stopped', null]);
});

it('passes the connection check on a reply cut short by its small size', async () => {
  const { config, call } = await gateway(
    json({ status: 'incomplete', output: [{ type: 'reasoning' }] }),
  );
  expect((await checkConnection(config, call)).ok).toBe(true);
});
