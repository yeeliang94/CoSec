// Alignment check for CoSec screens. See DESIGN.md, "Alignment".
// Paste into the browser console, or pass to a browser tool's JavaScript runner.
// It defines window.CoSecAlign and returns CoSecAlign.check():
// Pass the part you changed to keep the report to it, e.g. check(document.querySelector('main')).
//   check()  lists near misses: edges 1 to 3px apart, rows whose items are not
//            centred, controls side by side with different heights, parts with
//            uneven padding, spacing off the scale, stacked tables whose
//            columns do not line up, and too many lines: a tidy column has one
//            line where rows start and one where controls and links end.
//   guides() outlines every box, shades padding and draws the shared edges,
//            above dialogs and menus too. It redraws as you scroll.
//   clear()  removes the guides.
// Mark a deliberate bad example (a "Don't" sample) with data-align-ignore and every check skips it.
(() => {
  const SCALE = [0, 4, 8, 16, 24, 32];
  const NEAR = 3; // px: closer than this but not equal is a near miss
  const LINES_PER_COLUMN = 1; // a tidy column has one line where rows start and one where they end
  const SAME = 0.5; // px: rounding allowance
  const OVERLAY_ID = 'cosec-align-guides';
  const CONTROL = 'button, input:not([type=checkbox]):not([type=radio]), select, textarea, [role=button], .btn';
  const BOXY = 'button, input:not([type=checkbox]):not([type=radio]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=option], [popover], dialog, .btn';

  const visible = (el) => {
    // data-align-ignore marks a deliberate bad example (a "Don't" sample) that the checks should skip.
    if (el.closest('#' + OVERLAY_ID + ', .sr-only, .visually-hidden, [data-align-ignore]')) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || (r.width <= 1 && r.height <= 1)) return false;
    const cs = getComputedStyle(el);
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)') return false;
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0;
  };

  const name = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    if (cls.length) s += '.' + cls.join('.');
    const text = (el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return text ? `${s} "${text}"` : s;
  };

  // The left and right edge a reader sees: the text for text, the box for controls.
  const edges = (el) => {
    const box = el.getBoundingClientRect();
    if (el.matches(CONTROL) || el.matches('svg, img')) return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    // A list item's number is drawn by the browser, not as text, so an item numbered inside its box starts at the box.
    const ls = el.matches('li') ? getComputedStyle(el) : null;
    const numberedInside = ls && ls.listStylePosition === 'inside' && ls.listStyleType !== 'none';
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (!node) return null;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0);
    if (!rects.length) return null;
    return {
      left: numberedInside ? box.left : Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
  };

  const all = (root) => [root, ...root.querySelectorAll('*')];
  const items = (root) => all(root)
    .filter(visible)
    .map((el) => ({ el, e: edges(el) }))
    .filter((x) => x.e);

  const overlapX = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left);

  function nearEdges(list, side) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const d = Math.abs(a.e[side] - b.e[side]);
        if (d <= SAME || d > NEAR) continue;
        const stacked = Math.abs(a.e.top - b.e.top) > 4 && Math.abs(a.e.top - b.e.top) < 480;
        if (stacked && overlapX(a.e, b.e) > 0) out.push({ issue: `${side} edges ${d.toFixed(1)}px apart`, a: name(a.el), b: name(b.el) });
      }
    }
    return out;
  }

  function rows(root) {
    const out = [];
    for (const row of all(root)) {
      if (!visible(row)) continue;
      const cs = getComputedStyle(row);
      if (!cs.display.includes('flex') || cs.flexDirection.startsWith('column') || cs.flexWrap === 'wrap') continue;
      // A row set to top, bottom or baseline was aligned on purpose; only centred and stretched rows are checked.
      if (['flex-start', 'start', 'self-start', 'flex-end', 'end', 'self-end', 'baseline', 'first baseline', 'last baseline'].includes(cs.alignItems)) continue;
      // Children taken out of the row (open menus, pinned layers) are not part of its line.
      const kids = [...row.children].filter((k) => visible(k) && !['absolute', 'fixed'].includes(getComputedStyle(k).position) && !k.matches(':popover-open, dialog[open]'));
      if (kids.length < 2) continue;
      const boxes = kids.map((k) => k.getBoundingClientRect());
      const mids = boxes.map((r) => r.top + r.height / 2);
      const spread = Math.max(...mids) - Math.min(...mids);
      if (spread > 1) out.push({ issue: `row items off centre by ${spread.toFixed(1)}px`, a: name(row), b: kids.map(name).join(' | ').slice(0, 120) });
      const controls = kids.filter((k) => k.matches(CONTROL));
      if (controls.length > 1) {
        const hs = controls.map((k) => Math.round(k.getBoundingClientRect().height));
        if (new Set(hs).size > 1) out.push({ issue: `controls side by side with heights ${hs.join(', ')}px`, a: name(row), b: controls.map(name).join(' | ') });
      }
    }
    return out;
  }

  function padding(root) {
    const out = [];
    for (const el of all(root)) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el);
      const boxy = el.matches(BOXY)
        || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && el.innerText && el.innerText.trim() && el.children.length < 4 && !el.matches('td, th, tr, body, html, main, nav, aside, section'));
      if (!boxy) continue;
      const [t, r, b, l] = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat);
      if (Math.abs(l - r) > SAME) out.push({ issue: `padding left ${l}px, right ${r}px`, a: name(el), b: '' });
      if (!el.matches('input, select, textarea') && Math.abs(t - b) > SAME) out.push({ issue: `padding top ${t}px, bottom ${b}px`, a: name(el), b: '' });
    }
    return out;
  }

  function offScale(root) {
    const out = [];
    const props = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'rowGap', 'columnGap'];
    for (const el of all(root)) {
      if (!visible(el) || el.closest('.document-preview, [data-paper]')) continue;
      const cs = getComputedStyle(el);
      const bad = props.filter((p) => {
        const v = Math.abs(parseFloat(cs[p]));
        // A margin this large is almost always "auto", which pushes a part to one side; that is allowed.
        if (p.startsWith('margin') && v > 48) return false;
        // 1px is allowed: it is the hairline overlap that lets a tab underline cover the line below.
        return Number.isFinite(v) && v > 1.5 && !SCALE.some((s) => Math.abs(s - v) < 0.5);
      });
      if (bad.length) out.push({ issue: 'off the spacing scale: ' + bad.map((p) => `${p} ${cs[p]}`).join(', '), a: name(el), b: '' });
    }
    return out;
  }

  // Tables and fact grids stacked in one column must share their column lines (DESIGN.md, Grouping 6).
  function tableColumns(root) {
    const out = [];
    // Only grids that act like table rows or key facts count: small cells of text, no headings, sections or form controls.
    const isGrid = (el) => {
      const cs = getComputedStyle(el);
      if (!cs.display.includes('grid') || cs.gridTemplateColumns.split(' ').length < 2) return false;
      return [...el.children].every((k) => k.querySelectorAll('*').length <= 6 && !k.matches('section') && !k.querySelector('h1, h2, h3, h4, section, table, input, select, textarea, button'));
    };
    const tables = all(root).filter((el) => visible(el) && (el.matches('table') || isGrid(el)));
    const starts = (t) => {
      if (t.matches('table')) return [...(t.tHead?.rows[0] || t.rows[0] || { cells: [] }).cells].map((c) => c.getBoundingClientRect().left);
      const kids = [...t.children].filter(visible), top = kids[0]?.getBoundingClientRect().top;
      return kids.filter((k) => Math.abs(k.getBoundingClientRect().top - top) < 1).map((k) => k.getBoundingClientRect().left);
    };
    for (let i = 0; i < tables.length; i++) {
      for (let j = i + 1; j < tables.length; j++) {
        const a = tables[i].getBoundingClientRect(), b = tables[j].getBoundingClientRect();
        if (tables[i].contains(tables[j]) || tables[j].contains(tables[i])) continue;
        if (Math.abs(a.left - b.left) > SAME || Math.abs(a.right - b.right) > SAME) continue;
        const sa = starts(tables[i]), sb = starts(tables[j]);
        // Tables with different column counts share the first two column lines (the first column is always half).
        const n = sa.length === sb.length ? sa.length : Math.min(2, sa.length, sb.length);
        for (let k = 1; k < n; k++) {
          const d = Math.abs(sa[k] - sb[k]);
          if (d > SAME) out.push({ issue: `column ${k + 1} starts ${d.toFixed(1)}px apart in stacked tables or grids`, a: name(tables[i].querySelector('th, td') || tables[i]), b: name(tables[j].querySelector('th, td') || tables[j]) });
        }
      }
    }
    return out;
  }

  // Columns are the side-by-side blocks an area is split into, such as a main column and a details panel.
  // The outermost element with two or more wide children placed side by side defines them.
  function columns(root) {
    for (const el of all(root)) {
      if (!visible(el)) continue;
      const kids = [...el.children].filter((k) => visible(k) && k.getBoundingClientRect().width > 160);
      if (kids.length < 2) continue;
      const rects = kids.map((k) => k.getBoundingClientRect());
      if (rects.every((r, i) => i === 0 || r.left >= rects[i - 1].right - SAME)) return kids;
    }
    return [root];
  }

  // The lines a reader's eye follows, per column. An item starts a line when nothing in its column sits to its
  // left on the same line. A control or link ends a line when something sits to its left and nothing to its right.
  // Anything outside the columns (a page header, the tabs) belongs to the first column, which it must line up with.
  function lines(root, list) {
    const cols = columns(root);
    const groups = cols.map(() => []);
    // Dialogs and menus float above the page and keep their own edges, so they are left out unless they are the area checked.
    const floating = 'dialog, [role=dialog], [popover]';
    for (const x of list) {
      const f = x.el.closest(floating);
      if (f && !f.contains(root)) continue;
      const i = cols.findIndex((c) => c.contains(x.el));
      groups[i < 0 ? 0 : i].push(x);
    }
    const sameLine = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.bottom - a.top, b.bottom - b.top) / 2;
    return groups.map((g) => {
      const starts = new Map(), ends = new Map();
      for (const x of g) {
        const row = g.filter((y) => y.el !== x.el && sameLine(x.e, y.e));
        const left = row.some((y) => y.e.right <= x.e.left + SAME), right = row.some((y) => y.e.left >= x.e.right - SAME);
        if (!left) { const k = Math.round(x.e.left); starts.set(k, [...(starts.get(k) || []), x.el]); }
        // Only a control or link pushed away to the right end of its row ends a line; one that simply follows words (32px or closer) does not.
        const before = Math.max(...row.filter((y) => y.e.right <= x.e.left + SAME).map((y) => y.e.right), -Infinity);
        if (x.el.matches(CONTROL + ', a') && left && !right && x.e.left - before > 32) { const k = Math.round(x.e.right); ends.set(k, [...(ends.get(k) || []), x.el]); }
      }
      return { starts, ends };
    });
  }

  function lineCount(root, list) {
    const out = [];
    const describe = (m) => [...m].sort((a, b) => a[0] - b[0]).map(([x, els]) => `${x}px (${els.length}: ${name(els[0])})`).join(' | ');
    lines(root, list).forEach(({ starts, ends }, i) => {
      if (starts.size > LINES_PER_COLUMN) out.push({ issue: `column ${i + 1}: rows start on ${starts.size} different lines; a tidy column has ${LINES_PER_COLUMN}`, a: describe(starts), b: '' });
      if (ends.size > LINES_PER_COLUMN) out.push({ issue: `column ${i + 1}: controls and links end on ${ends.size} different lines; a tidy column has ${LINES_PER_COLUMN}`, a: describe(ends), b: '' });
    });
    return out;
  }

  function check(root = document.body) {
    const list = items(root);
    // Left-aligned text ends wherever its words end, so only controls, right-aligned text and links outside table cells are compared on the right.
    const rightAligned = (el) => ['right', 'end'].includes(getComputedStyle(el).textAlign);
    // A link counts only when its box hugs its words; a full-width link (a step or rail item) ends wherever its words end.
    const hugs = ({ el, e }) => el.getBoundingClientRect().right - e.right < 1;
    const controlsAndRightText = list.filter((x) => x.el.matches(CONTROL) || rightAligned(x.el) || (x.el.matches('a') && !x.el.closest('td, th') && hugs(x)));
    // Words pushed to the right end of a row (a state, a fix link) start wherever their length puts them, so their left edge is not compared.
    const pushedRight = (el) => {
      const p = el.parentElement, cs = p && getComputedStyle(p);
      if (!cs || !cs.display.includes('flex')) return false;
      // Items centred in a column (an empty state) start wherever their width puts them.
      if (cs.flexDirection.startsWith('column') && cs.alignItems === 'center') return true;
      if (cs.flexDirection.startsWith('column')) return false;
      const first = [...p.children].find(visible);
      return first !== el && (['space-between', 'flex-end', 'end', 'right'].includes(cs.justifyContent) || getComputedStyle(el).marginLeft === 'auto');
    };
    const leftCandidates = list.filter((x) => !pushedRight(x.el));
    const report = {
      leftEdges: nearEdges(leftCandidates, 'left'),
      rightEdges: nearEdges(controlsAndRightText, 'right'),
      rows: rows(root),
      padding: padding(root),
      offScale: offScale(root),
      tableColumns: tableColumns(root),
      lines: lineCount(root, list),
    };
    report.total = Object.values(report).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);
    return report;
  }

  let redraw = null;

  function clear() {
    if (redraw) { removeEventListener('scroll', redraw, true); removeEventListener('resize', redraw); redraw = null; }
    document.getElementById(OVERLAY_ID)?.remove();
  }

  function guides(root = document.body) {
    clear();
    draw(root);
    let queued = false;
    redraw = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; document.getElementById(OVERLAY_ID)?.remove(); draw(root); }); };
    addEventListener('scroll', redraw, true);
    addEventListener('resize', redraw);
    return 'Guides on: red box outlines, green padding, blue lines where rows start, purple lines where controls and links end. Fewer lines is tidier. CoSecAlign.clear() removes them.';
  }

  // The layer is a manual popover so it sits in the top layer, above open dialogs, drawers and menus.
  // Popovers in the top layer are placed against the window, so every box uses window coordinates.
  function draw(root) {
    const layer = document.createElement('div');
    layer.id = OVERLAY_ID;
    layer.setAttribute('popover', 'manual');
    layer.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;z-index:2147483647';
    const box = (r, css) => {
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;left:${r.left}px;top:${r.top}px;width:${Math.max(r.width, 0)}px;height:${Math.max(r.height, 0)}px;box-sizing:border-box;${css}`;
      layer.appendChild(d);
    };
    for (const el of all(root)) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      const cs = getComputedStyle(el);
      const [t, rt, b, l] = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(parseFloat);
      const [bt, br, bb, bl] = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(parseFloat);
      box(r, 'outline:1px solid rgba(220,40,40,.35)');
      if (t || rt || b || l) {
        // Padding sits inside the border, so shade the box less its borders.
        const inner = { left: r.left + bl, top: r.top + bt, width: r.width - bl - br, height: r.height - bt - bb };
        box(inner, `border-style:solid;border-color:rgba(46,160,67,.22);border-width:${t}px ${rt}px ${b}px ${l}px`);
      }
    }
    // Draw the lines rows start and end on. Few lines is the goal: each extra one is an edge the eye has to track.
    for (const { starts, ends } of lines(root, items(root))) {
      for (const x of starts.keys()) box({ left: x, top: 0, width: 1, height: innerHeight }, 'background:rgba(0,150,220,.7)');
      for (const x of ends.keys()) box({ left: x - 1, top: 0, width: 1, height: innerHeight }, 'background:rgba(200,0,200,.55)');
    }
    document.body.appendChild(layer);
    if (layer.showPopover) layer.showPopover();
  }

  window.CoSecAlign = { check, guides, clear };
  return check();
})();
