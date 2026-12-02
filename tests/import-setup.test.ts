import { describe, expect, it } from 'vitest';
import { missingSetup, setupSentence } from '../src/server/imports/gateway';
import { groupDigits, readWholeNumber, setupMessage } from '../src/components/imports/setup';
import { defaultImportSettings } from '../src/domain/imports';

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
