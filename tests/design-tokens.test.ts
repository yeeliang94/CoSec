import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const roots: string[] = [];
const checker = resolve('scripts/check-design-tokens.mjs');
function check(css: string) {
  const root = mkdtempSync(join(tmpdir(), 'cosec-design-'));
  roots.push(root);
  mkdirSync(join(root, 'src/app'), { recursive: true });
  writeFileSync(join(root, 'src/app/globals.css'), css);
  return spawnSync(process.execPath, [checker], { cwd: root, encoding: 'utf8' });
}
// DESIGN.md's fifteen colours, backdrop and shadow: globals.css must declare every one.
const palette = `--surface: #ffffff; --fill: #f5f7f8; --fill-strong: #e9eef1; --ink: #252b32;
  --muted: #606972; --line: #e0e3e6; --control-line: #8a949c; --primary: #284b5c;
  --primary-hover: #1e3b4b; --danger: #a83230; --danger-fill: #fdf8f8; --rail: #1c2d39;
  --rail-text: #c3ced7; --rail-selected: #314656; --scrollbar: #b9c2c9;
  --overlay-backdrop: rgba(28, 45, 57, 0.32); --shadow: 0 4px 16px rgba(28, 45, 57, 0.08);`;
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('design token quality gate', () => {
  it('rejects a self-referencing colour even when its consumers use token names', () => {
    const result = check(':root { --danger: var(--danger); }\n.error { color: var(--danger); }');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--danger → --danger');
  });

  it('rejects cycles through aliases', () => {
    const result = check(':root { --a: var(--b); --b: var(--c); --c: var(--a); }');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--a → --b → --c → --a');
  });

  it('accepts literal tokens and noncyclic aliases', () => {
    const result = check(`:root { ${palette} --error: var(--danger); }`);
    expect(result.status).toBe(0);
  });

  it('rejects a colour outside the fifteen, in :root or in a rule', () => {
    const offPalette = check(`:root { ${palette} --amber: #f0b400; }`);
    expect(offPalette.status).toBe(1);
    expect(offPalette.stderr).toContain('--amber');
    const raw = check(`:root { ${palette} }\n.note { background: rgba(0, 0, 0, 0.1); }`);
    expect(raw.status).toBe(1);
    expect(raw.stderr).toContain('raw colour');
  });

  it('rejects a missing or changed system colour', () => {
    const result = check(`:root { ${palette.replace('#606972', '#616972')} }`);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('--muted');
  });
});
