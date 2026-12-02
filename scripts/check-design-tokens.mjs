// Fails when a product stylesheet uses a colour or text size outside DESIGN.md's tokens.
// Scans every .css file under src/app. The document preview block is exempt: its typography
// belongs to the generated Word document.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const directory = 'src/app';
const files = readdirSync(directory)
  .filter((name) => name.endsWith('.css'))
  .sort()
  .map((name) => join(directory, name));

// The fifteen colours in DESIGN.md's table. :root must declare each with exactly this value and
// no other raw colour; everywhere else a colour comes from a variable.
const palette = new Map([
  ['--surface', '#ffffff'],
  ['--fill', '#f5f7f8'],
  ['--fill-strong', '#e9eef1'],
  ['--ink', '#252b32'],
  ['--muted', '#606972'],
  ['--line', '#e0e3e6'],
  ['--control-line', '#8a949c'],
  ['--primary', '#284b5c'],
  ['--primary-hover', '#1e3b4b'],
  ['--danger', '#a83230'],
  ['--danger-fill', '#fdf8f8'],
  ['--rail', '#1c2d39'],
  ['--rail-text', '#c3ced7'],
  ['--rail-selected', '#314656'],
  ['--scrollbar', '#b9c2c9'],
]);
// The two rgba values DESIGN.md names (backdrop and the one floating shadow), allowed in :root only.
const rootRgba = new Map([
  ['--overlay-backdrop', 'rgba(28, 45, 57, 0.32)'],
  ['--shadow', '0 4px 16px rgba(28, 45, 57, 0.08)'],
]);
const allowedSizes = new Set(['inherit']);
const rawColour = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/gi;
const problems = [];

// Tokens are shared across files, so collect every declaration before looking for cycles.
// A named token is not necessarily usable: CSS invalidates cycles, including self-references.
const dependencies = new Map();
const declaredIn = new Map();
const sources = files.map((file) => [file, readFileSync(file, 'utf8')]);
for (const [file, css] of sources) {
  for (const declaration of css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) {
    const [, name, value] = declaration;
    const refs = dependencies.get(name) ?? new Set();
    for (const reference of value.matchAll(/var\(\s*(--[\w-]+)/g)) refs.add(reference[1]);
    dependencies.set(name, refs);
    if (!declaredIn.has(name)) declaredIn.set(name, file);
  }
}
const visited = new Set();
function visit(name, path = []) {
  if (path.includes(name)) {
    const cycle = [...path.slice(path.indexOf(name)), name];
    problems.push(`${declaredIn.get(name)} cyclic token: ${cycle.join(' → ')}`);
    return;
  }
  if (visited.has(name)) return;
  for (const dependency of dependencies.get(name) ?? []) visit(dependency, [...path, name]);
  visited.add(name);
}
for (const name of dependencies.keys()) visit(name);

for (const [file, css] of sources) {
  const exemptStart = css.indexOf(
    '/* Document preview: same resolved model as the Word renderer */',
  );
  const exemptEnd = css.indexOf('/* Generated documents */');
  const rootStart = css.indexOf(':root {');
  const rootEnd = rootStart === -1 ? -1 : css.indexOf('}', rootStart);
  if (rootStart !== -1) {
    const root = css.slice(rootStart, rootEnd);
    for (const [, name, value] of root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      const colour = value.match(rawColour);
      if (!colour) continue;
      const expected = palette.get(name) ?? rootRgba.get(name);
      if (value.trim().toLowerCase() !== expected)
        problems.push(`${file} :root ${name}: ${value.trim()} is not a DESIGN.md colour`);
    }
    if (file.endsWith('globals.css'))
      for (const [name, value] of [...palette, ...rootRgba])
        if (!new RegExp(`${name}:\\s*${value.replace(/[()]/g, '\\$&')};`).test(root))
          problems.push(`${file} :root must declare ${name}: ${value}`);
  }
  let offset = 0;
  for (const [index, line] of css.split('\n').entries()) {
    const lineOffset = offset;
    offset += line.length + 1;
    if (lineOffset <= rootEnd) continue;
    if (exemptStart !== -1 && lineOffset >= exemptStart && lineOffset < exemptEnd) continue;
    const colourLine = !line.trim().startsWith('/*') && !line.includes('url(');
    for (const raw of colourLine ? (line.match(rawColour) ?? []) : [])
      problems.push(`${file}:${index + 1} raw colour ${raw}; use one of the fifteen in :root`);
    const size = line.match(/font-size:\s*([^;]+);/)?.[1].trim();
    if (size && !size.startsWith('var(--text-') && !size.endsWith('em') && !allowedSizes.has(size))
      problems.push(`${file}:${index + 1} font-size ${size}; use a --text-* role`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} design token problem(s). See DESIGN.md.`);
  process.exit(1);
}
console.log('Design tokens: colours and text sizes all come from DESIGN.md roles.');
