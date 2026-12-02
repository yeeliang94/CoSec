import { describe, expect, it } from 'vitest';
import { afterSignInPath, safeLocalPath, signInUrl } from '@/components/sign-in-return';
import { settleTyped } from '@/components/company/shares/holder-picker';

describe('sign-in return path', () => {
  it('keeps a local page and its query through sign-in', () => {
    const url = signInUrl('/companies/abc?tab=shares');
    expect(url).toBe('/login?next=%2Fcompanies%2Fabc%3Ftab%3Dshares');
    const next = new URLSearchParams(url.split('?')[1]).get('next');
    expect(afterSignInPath(next)).toBe('/companies/abc?tab=shares');
  });

  it('falls back to the default for anything that could leave the app', () => {
    for (const bad of [
      null,
      '',
      'companies/abc',
      '//evil.example',
      '/\\evil.example',
      'https://evil.example/',
      'javascript:alert(1)',
      '/\t/evil.example',
      ' //evil.example',
      '/.//evil.example',
      '/foo/..//evil.example',
      '/./login',
      '/login',
      '/login?next=%2Fpeople',
    ]) {
      expect(safeLocalPath(bad)).toBeNull();
      expect(afterSignInPath(bad)).toBe('/resolutions');
    }
  });

  it('does not add a destination that is already the default', () => {
    expect(signInUrl('/')).toBe('/login');
    expect(signInUrl('/resolutions')).toBe('/login');
    expect(signInUrl('//evil.example')).toBe('/login');
  });
});

describe('holder name typed in full', () => {
  const people = [
    { id: 'person-000001', fullName: 'QA Codex Member' },
    { id: 'person-000002', fullName: 'Tan Wei' },
    { id: 'person-000003', fullName: 'Tan Wei' },
  ];

  it('settles a unique exact name once its search answers', () => {
    const search = { q: 'qa codex member', people };
    expect(settleTyped(search, '  qa codex member ')?.id).toBe('person-000001');
  });

  it('still needs a choice for namesakes, no match, or an unsure list', () => {
    expect(settleTyped({ q: 'Tan Wei', people }, 'Tan Wei')).toBeUndefined();
    expect(settleTyped({ q: 'Nobody', people }, 'Nobody')).toBeUndefined();
    expect(settleTyped(null, 'QA Codex Member')).toBeUndefined();
    // An answer for older text, or one cut short, cannot prove the name is unique.
    expect(settleTyped({ q: 'QA', people }, 'QA Codex Member')).toBeUndefined();
    expect(
      settleTyped({ q: 'QA Codex Member', people, truncated: true }, 'QA Codex Member'),
    ).toBeUndefined();
  });
});
