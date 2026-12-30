import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  gatewayApproved,
  gatewayConfig,
  gatewayProblem,
  missingSetup,
  setupSentence,
} from '../src/server/imports/gateway';
import { groupDigits, readWholeNumber, setupMessage } from '../src/components/imports/setup';
import { defaultImportSettings } from '../src/domain/imports';
import type { Settings } from '../src/domain/model';

describe('bulk import setup', () => {
  const off = { ...defaultImportSettings };
  const on = { ...defaultImportSettings, gatewayUrl: 'https://gateway.test/v1', model: 'reader' };

  it('lists every missing item together', () => {
    expect(missingSetup(off, undefined)).toEqual(['Gateway address', 'API key']);
    expect(missingSetup(off, 'key')).toEqual(['Gateway address']);
    expect(missingSetup({ ...on, model: '' }, undefined)).toEqual(['Model name', 'API key']);
    expect(missingSetup(on, 'key')).toEqual([]);
  });

  it('reads as one short line', () => {
    expect(setupSentence(['Gateway address', 'API key'])).toBe(
      'Gateway address and API key not set',
    );
    expect(setupSentence(['Model name'])).toBe('Model name not set');
    expect(setupSentence(['Gateway address', 'Model name', 'API key'])).toBe(
      'Gateway address, model name and API key not set',
    );
  });

  it('gives settings instructions only to someone who can change Settings', () => {
    expect(setupMessage(null, true)).toBeNull();
    expect(setupMessage('API key not set', true)).toEqual({
      text: 'API key not set',
      settingsLink: true,
    });
    expect(setupMessage('API key not set', false)).toEqual({
      text: 'Ask an administrator to set up bulk import',
      settingsLink: false,
    });
  });

  it('groups and reads large limits', () => {
    expect(groupDigits(3_000_000)).toBe('3,000,000');
    expect(groupDigits(4)).toBe('4');
    expect(readWholeNumber('50,000,000')).toBe(50_000_000);
    expect(readWholeNumber(' 12 ')).toBe(12);
    expect(readWholeNumber('1.5')).toBeNaN();
    expect(readWholeNumber('')).toBeNaN();
  });
});

describe('approved gateway addresses', () => {
  afterEach(() => vi.unstubAllEnvs());
  const list = 'https://gateway.test/v1, http://127.0.0.1:4000/v1';

  it('allows only a listed address, however it is written', () => {
    for (const same of [
      'https://gateway.test/v1',
      'https://gateway.test/v1/',
      'HTTPS://Gateway.Test:443/v1',
      'http://127.0.0.1:4000/v1',
    ])
      expect(gatewayApproved(same, list), same).toBe(true);
    for (const other of [
      'https://attacker.test/v1',
      'https://gateway.test/other',
      'https://gateway.test/v1/../other',
      'https://gateway.test:8443/v1',
      'http://gateway.test/v1',
      'https://gateway.test.attacker.test/v1',
      'https://gateway.test@attacker.test/v1',
      'https://user:pass@gateway.test/v1',
      'https://gateway.test/v1?to=x',
      'https://gateway.test/v1#x',
      'http://127.0.0.1:4001/v1',
      '',
    ])
      expect(gatewayApproved(other, list), other).toBe(false);
    expect(gatewayApproved('https://gateway.test/v1', '')).toBe(false);
  });

  it('turns bulk import off for an address saved before it had to be approved', () => {
    vi.stubEnv('OPENAI_API_KEY', 'key');
    vi.stubEnv('AI_GATEWAY_ADDRESSES', '');
    const saved = { ...defaultImportSettings, gatewayUrl: 'https://gateway.test/v1', model: 'm' };
    const settings = { importSettings: saved } as Settings;
    expect(gatewayProblem(saved)).toBe('Gateway address not approved');
    expect(gatewayConfig(settings)).toBeNull();
    vi.stubEnv('AI_GATEWAY_ADDRESSES', list);
    expect(gatewayProblem(saved)).toBeNull();
    expect(gatewayConfig(settings)?.apiKey).toBe('key');
  });
});
