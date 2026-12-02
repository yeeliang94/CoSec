# CoSec Workspace design

How every screen in this app looks and reads. Read this before you build, change or prototype any screen, tab, drawer, dialog, menu, stylesheet or prototype HTML.

This file is the whole design system. Where it is silent, the owner's general UI taste notes fill the gap (AGENTS.local.md says where they are); where the two disagree, this file wins.

The visual reference is the "CoSec Workspace design system" board in Claude Design (its link is in AGENTS.local.md). It has six boards: Foundations, Shared parts, Rules, Alignment, Motion and the dropdown, and an Example screen. Every screen of the app as built is drawn on the separate screens canvas (`design/canvas/`, see AGENTS.md).

The app is desktop only. Design and check at 1280px and 1440px wide, in current Chrome and Edge. Never design or check phone or tablet widths, and add no fallbacks for other browsers.

## Moving to this system

The owner approved this smaller system on 2 December 2026. The stylesheets in `src/app/` still carry older values in places. The rules:

- New and changed screens use only the values below.
- When you touch a screen, move what you touch onto these values. Never add an old value.
- The colour table's "Replaces" column names the old variables each new one takes over. Until the new variable exists in `src/app/globals.css`, add it there in the same change, with the same value.
- Change a value in `globals.css` and here in the same commit.

## The feel

Restrained, precise and familiar, like a well-kept statutory register. The people using it are company secretaries working through companies, resolutions and returns. Company names, the next action and dates carry the page; everything else steps back. White working surfaces, one dark slate rail, one dark slate for every action. When in doubt, take it out.

## Colour

Fifteen variables. Use them, never a raw hex, in a stylesheet. `npm run check:design` fails on a raw colour outside `:root`. Adding a colour needs the owner's agreement.

| Variable | Value | Use | Replaces |
|---|---|---|---|
| `--surface` | `#ffffff` | Page, panels, fields, drawers, dialogs | |
| `--fill` | `#f5f7f8` | Row or button under the pointer, disabled button | `--row-hover`, `--table-header` |
| `--fill-strong` | `#e9eef1` | Chosen list item, button while pressed | `--selection`, `--control-pressed` |
| `--ink` | `#252b32` | Text, values, record names | |
| `--muted` | `#606972` | Secondary text, column names, placeholders, quiet icons, the warning icon | `--table-header-text`, `--placeholder`, `--tenant-text`, `--action-text`, `--warning-text` |
| `--line` | `#e0e3e6` | Every hairline: under table headers, between rows, between panels | `--border`, `--row-border` |
| `--control-line` | `#8a949c` | Edge of buttons, fields and selects | `--control-border`, `--input-border`, `--control-hover-border` |
| `--primary` | `#284b5c` | Primary button fill, links, chosen tab underline, current step fill, focus outline | `--focus` |
| `--primary-hover` | `#1e3b4b` | Primary button and links under the pointer | |
| `--danger` | `#a83230` | Blocked, overdue, a failed action, a true blocker's icon | |
| `--danger-fill` | `#fdf8f8` | Behind a failed action's message only | `--danger-surface` |
| `--rail` | `#1c2d39` | The left rail | `--navigation` |
| `--rail-text` | `#c3ced7` | Rail items | `--navigation-text`, `--navigation-muted`, `--navigation-heading` |
| `--rail-selected` | `#314656` | Current rail item, rail item under the pointer | `--navigation-selected`, `--navigation-hover` |
| `--scrollbar` | `#b9c2c9` | Scrollbar thumb at rest | `--scrollbar-thumb` |

The dimmed backdrop behind a drawer or dialog is `rgba(28, 45, 57, 0.32)` (`--overlay-backdrop`). The document preview is paper, not interface, and keeps its own black and greys.

- **Colour only where the reader must act.** Preparing, waiting, in review, complete and ready are plain ink text. Red is the only status colour: blocked or overdue. No amber, no green.
- **No fills for emphasis.** No yellow boxes, tinted rows or coloured side rails. The one tinted fill is `--danger-fill` behind a failed action.
- **Links are dark slate with a thin underline** (`--control-line` underline, 3px below the text, turning slate under the pointer). Slate alone sits too close to the ink to be seen, so the underline marks the link. Record names in a table's first column are bold instead of underlined.
- **Contrast.** Text at least 4.5:1 on its background; icons and control edges at least 3:1.

## Type

The font is the computer's own: `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` (`--font-sans`). Nothing is downloaded.

Four sizes and two weights. Every size is a `--text-*` role, multiplied by the reader's text-size preference (`--scale`, set on the Settings page). `npm run check:design` fails on any other font size.

| Role | Size | Weight | Line height | Use |
|---|---|---|---|---|
| `--text-title` | 20px | 600 | 1.3 | The one title on a page, record or working screen |
| `--text-section` | 16px | 600 | 1.3 | Section headings, group headings, drawer and dialog titles, the rail's app name |
| `--text-body` | 14px | 400 | 1.45 | Everything else, including labels, links, tabs, step lists and buttons |
| `--text-meta` | 12px | 400 | 1.45 | Table column names, the back link, registration numbers, hints |

- 600 is for the two heading sizes, the chosen tab, the primary button and the record name in a table's first column. Nothing else is bold.
- No letter spacing anywhere.
- Sentence case everywhere: titles, tabs, buttons, column names.
- Numbers, dates and registration numbers use tabular figures. Amounts are right-aligned.
- Titles and dialog questions use `text-wrap: balance`; prose and warnings use `text-wrap: pretty`.
- Prose stays under about 75 characters a line. Tables may be wider.
- The document preview keeps Word's own heading sizes. It is the printed page, not interface.

## Space

Five steps: **4, 8, 16, 24, 32**. Nothing else, inside parts or between them.

| Step | Job |
|---|---|
| 4 | Label to its field, an arrow to its word |
| 8 | Icon to its word, buttons and controls side by side, a heading to the text it heads, column names to their hairline |
| 16 | A heading row to its table or list, between fields in a form, between key facts, between related blocks, under the tabs, the side padding inside buttons, fields, table cells and rail items |
| 24 | Page top, drawer and dialog padding, above dialog buttons |
| 32 | Between sections, page sides, a working panel to its preview |

A section heading sits 8px above text, 16px above a table, and 32px below the section before it. That difference is what makes a heading belong to its content. Never put the same gap above and below a heading.

## Grouping

When a screen feels crowded or "off" and nobody can say why, it is almost always one of these six. Use their names in reviews.

1. **Gaps step.** A gap says how related two things are: the closer they are related, the smaller the gap. Inside a group is tighter than between groups, which is tighter than between sections. Two neighbours of different rank never share a gap. A heading, a toolbar and a table all 8px apart read as one lump, and the page feels crowded however much white space surrounds it.
2. **One material per block.** Each block is drawn in one kind of edge. A table is hairlines running edge to edge, so anything that sits on it (its search and filter) is drawn as lines too, with no box and no corners. A form is boxes. Never set rounded boxes on top of a table of straight lines.
3. **Full width or nothing.** Anything on top of a table spans the table's full width, starting and ending on its edges. A row of controls that stops short leaves a ragged right edge.
4. **Earn the control.** Search and filters appear only on lists longer than 10 rows. A short list is a heading, one action and the table.
5. **Same job, same look.** Parts that do the same job on one page look identical. Every section heading's action is a link at the right end of its heading line, whether it opens a page (Open people) or adds something (Add branch). So every heading row is the same height, and every heading sits the same distance above its table.
6. **Stacked tables share columns.** Tables stacked in one column use one column grid: the first column takes half the width and the others split the rest equally. Their columns then start on the same lines down the page, whatever words are in them. Never let a table size its columns to its content.

## Corners, heights, depth

- **Corners:** 4px for every control and rail item, except a list's search and filter, which are lines (see Grouping). 8px for things that float: dialogs, menus, hints. The drawer is square because it touches the window edge. No pills and no circles beside rectangles.
- **Heights:** 36px for every control: buttons, fields, selects, rail items, step list items. 28px for a compact control inside a table row or an editor toolbar. Table rows 44px, the table header 36px. Text areas grow with their content (`field-sizing: content`). Anything holding text uses `min-height`, so larger text never gets cut.
- **Depth is flat.** Panels have no shadow and usually no border. Things that float share one shadow, `0 4px 16px rgba(28, 45, 57, 0.08)` (`--shadow`). A dimmed backdrop, never blur.
- **Scrollbars** are thin and quiet, but always there, so the reader can see that a panel scrolls and how far. Thin width (`scrollbar-width: thin`), a `--scrollbar` thumb on a clear track, turning `--control-line` under the pointer. No arrows, no track fill, no hiding until scroll. Every scrolling panel keeps `scrollbar-gutter: stable`, so content does not jump when a scrollbar appears. On the dark rail the thumb is `--rail-selected`.
- **Focus:** a 2px `--primary` outline with a 2px gap, on every button, link and field, shown only to someone moving by keyboard (`:focus-visible`). On the dark rail the outline is `--rail-text`, because slate cannot be seen there. The pointer never draws an outline: hovering or clicking a button changes its shade only (see Motion).

## Layout

- **Shell.** The dark rail on the left, no top bar. Rail order: Resolutions, Annual returns, Companies, People, Documents, with Settings, the signed-in person and Sign out at the foot. Pages start with their title.
- **Page header.** A back link (12px, muted, arrow first), the title, and for a company its registration number. Actions sit on the right of the title. Nothing else: no subtitle, helper text, tags or warnings between the title and the tabs.
- **Record pages** (a company): one column: back link, header, tabs, then the sections. No side panel. The Overview tab opens with a Details section, its key facts laid on the same column lines as the tables below it, with "Edit details" as its link. The header's button, the tabs and every section link end on the one right edge, so the page has one line where rows start and one where actions end. A side panel was tried and dropped: at 1280px it leaves too little room for the nine tabs. Company tabs: Overview, People, Shares, Charges, Annual returns, Resolutions, Documents, Resolution settings, History. The tab lives in the address (`?tab=shares`).
- **Working screens** (writing a resolution, editing wording or a layout, filling an annual return) fill the window. The rail narrows to 56px icons with a button to widen it. The page does not scroll; each panel scrolls on its own, with `scrollbar-gutter: stable`.
- **Resolution writing:** a 480px working panel beside a live preview that is always visible. Steps across the top: Details, Wording, Answers, Signers, Finish. Back and Continue in a fixed bar at the bottom.
- **Annual return:** a 220px step list on the left (Filing information, A to G, Check and download), the step in the middle, Back and Continue in a fixed bar. Missing particulars open a drawer that saves to the source record.
- **Long logs** (Audit, a company's History) are grouped by day: a section heading per day ("Today, 2 Dec 2026"), its own table with the time only, 32px between days. The tables share one column grid; the list's search sits once above the first day. An opened entry steps its parts apart: 16px, key facts, 24px, a Changes table (Field, Before, After), 16px, Technical details as a disclosure, 24px before the next row. No boxes and no fills.
- **People:** a 380px list beside the chosen person.
- **Template editors:** Fields on the left, the wording in the middle, tabs Preview, Settings and Versions on the right.
- **Forms** follow one reading line, at most 640px wide (`--form-measure`), labels above fields. Every field in a stack (text, dropdown, file, date, number) fills the column: 640px on a page, the body's width in a drawer, the panel's width in a working panel. So every field starts and ends on the same two edges. Put two fields side by side only when they are one decision (Role and From, Minimum and Maximum); they split the column into equal halves 16px apart, so their outer edges match the fields above and below. Label to field 4px, field to field 16px.

## Shared parts

One part per job. Reuse it before making a new one. If you add a part or change one, update this table and the board in the same change.

| Need | Use | Notes |
|---|---|---|
| The one main action | `button.primary` | Slate fill, white text, weight 600, 36px. At most one per page or drawer. |
| Another action that changes something | `button` (secondary) | White, `--control-line` edge, 36px. In-section saves use this. |
| Icon-only or low-key action | `button.quiet` | A bare grey 16px icon in a 36px square, no edge; `--fill` under the pointer. Needs an `aria-label` and a `Hint` with the same words. |
| Going somewhere or opening detail | `Link` | Body size, slate, thin underline. No chevron, unless it opens another page. Links in a page header and beside a section heading are links, never outlined buttons, even when they add something: "Add branch" opens a drawer, and the drawer's button does the saving. |
| Back to the list | `BackLink` | 12px, muted, arrow first, no underline. One per page, above the title. |
| Page title and actions | `PageHeader` | Title left, actions right. |
| Views of one record | `Tabs`, `TabPanel` | Words on one line over a hairline, 24px apart. The chosen tab is ink, weight 600, with a 2px slate underline. Arrow keys move between tabs. No counts. |
| Rows of records | `table` | No header fill: 12px muted column names with one hairline under them, hairlines between rows, `--fill` under the pointer. First and last columns flush with the section edge. One value per cell. Fixed column layout (`table-layout: fixed`): the first column is half the width and the rest share the remainder equally, so stacked tables line up. A column name sorts when clicked: the sorted one turns ink and carries a 16px arrow; the others stay muted with no arrow. Long lists show 50 rows, then one line with the count ("50 of 312 people") and a "Show 50 more" link at the right end. No page numbers. |
| Search and filter a long list | `ListFilter` | Only on lists over 10 rows. One 44px row that is the table's top edge: a search icon, a borderless search field filling the row, and the filter as plain text with a chevron at the right end. One hairline under the full width; no box, no corners. Focus shows the usual slate outline. The filter opens the same dropdown list, lined up with its text. The list's add button sits on the heading line, not here. |
| A row's other actions | `RowMenu` | One More actions menu (Copy, Hide, Archive) per row. A popover placed by the browser. |
| A state | Plain text | In its own column or labelled field. No dot, pill, badge or box. Red only for blocked or overdue. |
| Something needs attention | `Message` | One line: the outlined warning icon in `--muted` and a fact in eight words or fewer on the left; the link that fixes it at the right end of the line, at least 16px from the fact, like a section heading and its link. Red icon for a true blocker. A failed action is red text on `--danger-fill`. Sits at the top of the content it concerns, never between a title and its tabs. |
| More about something | `Hint` | An information icon, or the control itself, that shows one short sentence on hover and keyboard focus (`popover="hint"` with `interestfor`). 12px ink text on white, a hairline edge, 8px corners and the one floating shadow, the same look as menus and the dropdown list. Never the only place a blocker is stated. |
| Steps of a guided job | `StepList` | A plain list; the current step filled slate with white text. An outlined warning icon on a step shows something is missing there. |
| Create or edit beside a page | `Drawer` (`dialog.drawer`) | 650px from the right, title and an icon close at the top, fixed action bar at the bottom (Cancel, then the primary), body scrolls. A click outside closes it unless something is unsaved. |
| A question that blocks | `Dialog` | One question as the title, no sentence under it. The primary button names the result ("Complete and lock"). Cancel first, the primary last, bottom right. Escape closes; focus returns to the button that opened it. |
| Fields | `Field` | Label above (14px, regular), 36px field, `--control-line` edge, 4px corners. An empty required field shows a red edge only after the person leaves it (`:user-invalid`). A field that is off for now has `--fill` behind it, a `--line` edge and muted text, and is used only when it will come back on this screen; a locked record shows facts instead. |
| Pick from a list | `Dropdown` | Our own part, never the computer's menu. A 36px button in the field look: the chosen value on the left, a 16px chevron on the right, as wide as its widest choice. The list floats 4px below, exactly as wide as the button, white, 8px corners, 8px padding, one shadow, a 1px edge that is see-through (so its text lines up with the button's), at most 320px tall then scrolls. Rows are 36px with 8px side padding and 4px corners; the row under the pointer or arrow keys is `--fill`; the chosen row is weight 600 with a slate tick on the right, lined up under the chevron. Opens up instead of down when there is no room below. Keys: Down or Up opens it; arrows, Home and End move; typing jumps to a match; Enter or Space chooses; Escape closes; Tab closes and moves on. Focus returns to the button. Built on `popover`, so it sits above everything and a click outside closes it. Inside a `ListFilter` the button has no edge or padding, and its list is as wide as its widest choice, right edge on the chevron's right edge. |
| Choose options | Checkboxes and radios | Rows split by hairlines, never bordered cards. A field that depends on an option appears under it, indented to its text, only while it is chosen. |
| Secondary detail | `Disclosure` (`details`) | Label as a link with a small chevron that turns up when open. Never the browser's triangle. |
| Key facts | `.facts` | Label (12px muted) over value, 16px between rows, in a grid on the page's table column lines: the first column half the width, the others a quarter each. Long values (an address) go in the first column. |
| Nothing to show | `Empty` | "No [things]": a few muted words, no full stop, with the action under it. The only empty-state look. |
| A brief result | Status line | For an action's result only. Sits where warnings sit, at the top of the content it concerns: a muted tick and the result in a few words, with Undo at the right end when it can be undone. Fades after 6 seconds or on the next action. A failure stays, as red text on `--danger-fill`, until it is fixed. Nothing floats in a corner, and missing evidence stays on the page, not in a toast. |
| Attach a file | `FileField` | One part for signed copies, workbooks and imports. Looks and lines up like a field: label above, 36px high, `--control-line` edge. The file's name (and size, muted) on the left, its one action ("Choose file" or "Remove") as a link at the right end. A file can be dropped on it; it turns `--fill` while one is held over. No dashed drop box. A wrong file type is one sentence under it. |
| A setting that is on or off | Checkbox | The same tick box as everywhere else, saving when changed. No switch: it would be a second control for the same job and the only pill in the app. |

Icons are outlined line icons, 16px, stroke 1.6, round caps and joins, `currentColor`, drawn by the `Icon` part. Never as CSS masks or pasted drawings.

Use the browser's own parts rather than rebuilding them in script: `dialog`, `popover` for menus, the dropdown list and hints, `field-sizing`, `:user-invalid` and `focusgroup` for arrow keys. The dropdown is the one part we draw ourselves, because the computer's own menu cannot be styled or animated to match.

## Motion

Motion is fluid and quiet. It shows where something came from and where it went, then gets out of the way. Nothing moves for decoration.

**The feel.** Things arrive fast and settle softly: quick at the start, easing into place, with no overshoot and no bounce. They leave faster than they came. Nothing waits for an animation to finish before you can act; clicking again mid-way reverses it smoothly from where it is.

| Variable | Value | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | Everything. One curve for the whole app. |
| `--t-fast` | 120ms | Colour, background and edge changes on hover, press and focus |
| `--t-move` | 160ms | Small things that appear or move: dropdown lists, menus, hints, a chevron turning, a disclosure opening |
| `--t-panel` | 240ms | Large things: a drawer sliding in, a dialog appearing |
| `--t-exit` | 100ms | Anything leaving. Exits are always quicker than entrances. |

**How each thing moves.**

- **Dropdown lists, menus and hints** fade in while dropping 4px from the button that opened them and growing from 98% to full size, with the origin at the button's edge. They fade back the same way on close. A list that opens upwards rises 4px instead.
- **Chevrons** turn 180 degrees in step with the list they open.
- **Drawers** slide 24px in from the right while fading in; the backdrop fades in with them. They do not travel the whole width of the screen.
- **Dialogs** fade in and grow from 98% to full size, centred. The backdrop fades.
- **Disclosures** open their height smoothly (`interpolate-size: allow-keywords`) while the content fades in.
- **Buttons** change colour over 120ms and press in to 98% for 100ms while held.
- **Hover** changes colour only. Nothing grows, lifts or casts a new shadow.

**Rules.**

- Move only `opacity` and `transform`. Never animate width, height, top, left, margins or padding (disclosures are the one exception, through `interpolate-size`), because they shake the layout around them.
- Use CSS transitions, not keyframes, so an animation can reverse half-way. Entrances use `@starting-style`; things that appear and disappear also transition `display` and `overlay` with `allow-discrete`.
- No page entrances, no animated table rows, no loading shimmer longer than the wait, no parallax, no scroll effects.
- Never more than one thing moving at once in the same spot.
- **Reduced motion.** When the system setting or the Settings page's Reduce motion tick box is on, nothing moves or grows. Fades stay, at 120ms, so things still do not snap in. Focus and result feedback stay.

## Behaviour

- **Autosave.** Details, answers and wording save shortly after typing stops. The header says "Saving…", "Saved 5 Nov 2026, 14:30" or "Not saved". A failed save keeps what was typed and says why. Decisions (a signed copy, an outcome) keep their own save button.
- **No double submits.** A button that changes records is disabled while it works, then the page reports the real result.
- **Disabled means "back soon".** A button or field is disabled only when it will come back on this screen, and a disabled button carries a hint saying why ("Fix the 1 item above first"). Anything else is removed, not disabled.
- **Waiting for a page.** The heading and column names show at once; one muted line ("Loading companies…") stands where the rows will be, only after 300ms, so a quick load shows nothing. No spinner, no grey bars.
- **A long job** says what is running and how far, in words and numbers ("Importing companies, 12 of 40"), with Stop at the right end when it can stop. A 2px slate line shows progress when the count is known. The button that started it names the work ("Importing…") and stays off until it ends.
- **A locked record** reads as facts, not greyed-out fields: one line at the top with a lock icon and since when ("Completed 5 Nov 2026"), and the way out ("Reopen") at the right end. Save buttons are removed, not disabled.
- **Text too long for its space.** Only words in a table cell or a key fact may be cut short with an ellipsis, with the full text in a hint on hover and keyboard focus. Titles wrap. Numbers, dates, amounts and registration numbers are never cut: the column is made wide enough.
- **Errors** sit next to their field and keep what was typed. A long form also lists them at the top.
- **The address names what is on screen,** so Back, Forward and reload return to it. Every browser tab title names the page first: "Companies – CoSec Workspace" (en dash).

## Alignment

Alignment is exact. Two edges that are meant to line up are the same pixel, not one or two pixels apart. A near miss reads as a mistake even when nobody can say why, so it counts as a bug.

**Left, right or centre.** Everything is left-aligned unless it is on this list:

| Aligned | What |
|---|---|
| Left | Text, headings, labels, fields, table words, warnings, lists, the step list, the rail |
| Right | Numbers and amounts in tables, a page header's actions, a section heading's link, a warning's fix link, dialog and drawer buttons |
| Centre, both ways | The text and icon inside a button, an icon inside an icon button, an empty state in its area, a dialog on the screen |
| Centre, up and down only | Every item in a row: an icon beside its words, controls in a toolbar, a heading beside its link, a cell's text in its row |

Never centre a heading, a paragraph, a form or a table cell.

**Edges.** Fewer lines is the goal. Each edge is a line the eye has to follow, so a tidy column has exactly two: one where every row starts and one where every right-hand action ends. A third line is a question to answer, not a style.

- **One left edge per column.** Back link, title, tabs, warnings, section headings, column names, row text and fields share one left edge. The same holds for a drawer: title, fields and the first button's text edge line up inside its padding.
- **One right edge per column.** Page header actions, section links, warning fixes and the last table column end on the same right edge.
- **Shared top line.** Side-by-side panels start at the same height, their headings on one line.
- **Flush, not indented.** A table's first column and a list's text start on the section edge, with no extra inset. Numbered lists put the number on the edge and the words right after it, on the same line (`list-style-position: inside`).
- **Stacked tables share column lines.** See Grouping 6.

**Padding.**

- **Symmetric.** Left and right padding inside a part are equal, and so are top and bottom. Buttons, fields, cells, rail items, step list items, hints, drawers and dialogs. The one exception: a table's first and last cells sit flush with the section edge.
- **Set once, in the part.** Padding comes from the shared part, never from the screen around it.
- **Text, not boxes, lines up.** When a padded part (a step list item, a rail item, a chosen row) sits under unpadded text, it is the text inside that lines up with the edge above, not the box.

**Rows.**

- **Centred on the row.** Set `align-items: center` on the row, never nudge one item with a margin or `top`.
- **Same heights.** Controls side by side share one height: 36px, or 28px when compact.
- **Equal gaps.** Siblings get one gap set on the parent with `gap`, never margins on single items.
- **Numbers right, words left** in every table.
- **No one-off values.** A number off the spacing scale means the layout is wrong.

### How to check it

Every screen change is checked by eye and by script before it is called done, at 1280px and 1440px.

1. **Run the alignment check.** In the browser, run the code in `scripts/check-alignment.js` on the page (paste it into the console, or pass it to a browser tool's JavaScript runner). It lists near misses: left or right edges 1 to 3px apart, items in a row whose centres differ, controls side by side with different heights, and parts whose padding is not symmetric. It also counts lines: in each column, rows should start on one line and right-hand actions end on one line, and stacked tables should share their column lines. It reports anything more. To check only the part you changed, pass it in: `CoSecAlign.check(document.querySelector('main'))`. Fix every line it reports in the area you changed, or state why it is intended.
2. **Turn on the guides.** Run `CoSecAlign.guides()` from the same script. It outlines every box, shades padding, and draws a blue line where rows start and a purple line where right-hand actions end. A tidy screen shows one of each per column. Count them: more lines means more edges to fix. Take a screenshot of each area you changed and zoom in to 200%. Every edge that should touch a guide line touches it.
3. **Check the centres.** For each button, icon button and row you changed, zoom in and confirm the space above equals the space below, and left equals right.
4. **Turn the guides off** with `CoSecAlign.clear()` before any screenshot you report.
5. **Read the grouping.** For each section you changed, name the gaps from top to bottom and confirm they step (see Grouping). Confirm everything on a table spans its width and is drawn in lines, that search and filters appear only on lists over 10 rows, that every section heading's action is a link, and that stacked tables share their column lines (the alignment check reports any that drift).

## Declutter

- **The label is the copy.** No helper text under fields, no captions under titles, no small labels above titles. If a label needs explaining, rewrite the label or add a `Hint`.
- **Say each thing once.** A title appears in one place; a status once per row.
- **No counts** on tabs, filters, rail items or group headings. One results line such as "9 companies" may sit beside a toolbar.
- **No separators made of symbols.** Never "·". Write the relationship in words, or use a comma, colon or brackets: "Director (proposed)".
- **Whitespace, not rules.** Sections are split by 32px of space. Section headings have no underline. Never stack two lines.
- **No decoration.** No metric cards, avatar discs, coloured edges, emoji or icons beside headings.
- **One line per cell.** A second fact gets its own column. Empty cells stay blank, with no dash.
- **Three action tiers.** A primary button for the one main action, secondary buttons for other changes, links for going somewhere. A section heading's action is always a link, because it opens the place where the change is made. See Shared parts.

## Wording

Show on the page only what the reader needs in order to act now. Good to know goes in a `Hint`. Never needed is deleted.

- Professional, plain business English. Sentence case, no exclamation marks.
- **A warning is a fact and a fix, in eight words or fewer:** "Director list not updated", with the link "Update people" at the right end of the line. No second sentence.
- **Never explain how the app works on the page.** How it saves, what gets recorded, what happens later: a hint, or nothing.
- **A confirmation is one question; the button names the action.** "Complete this resolution?" with "Cancel" and "Complete and lock".
- **Instructions for another program are a numbered list of short commands:** "Open the workbook", "Validate", "Generate XBRL". A done step collapses to one line.
- **A list of problems starts as a count** ("3 to fix"), which opens the list. One problem is shown in full.
- **A disabled button carries a hint saying why** ("Fix the 1 item above first").
- Name the thing or the action: "New resolution", "Mark complete", "Download Excel". A consequential action names its object or version.
- One name per thing everywhere: reusable text is "wording", never "clause" or "paragraph". The library is "Templates", with tabs Wording, Layouts and Document types.
- An error says what happened and what to do, in one sentence.
- An empty state is a few words with no full stop: "No open resolutions".

## Dates and figures

- Dates read "5 Nov 2026": no leading zero, three-letter month, "Sep" not "Sept". Lists show the day only.
- Times read "5 Nov 2026, 14:30" in Kuala Lumpur time, with no zone. The Audit log shows date and time.
- Amounts use thousands separators and two decimals in money columns: "1,500,000.00". Share counts have no decimals.

## States to check

Check every changed screen in the browser at 1280px and 1440px in each state it has: each page and tab, each drawer, dialog, menu, dropdown and hint (open, closing and closed), the empty state, the error state, disabled buttons, keyboard focus and a larger text size.

## How screen work runs

1. Read this file.
2. Build an HTML prototype from these values and get the owner's approval.
3. Change the app code, reusing the shared parts above and the variables in `globals.css`.
4. Draw the change on the screens canvas (`design/canvas/`) in the same commit.
5. If you add a part or change a value, update this file and the design system board in the same change.
6. Run the alignment check and the guides from `scripts/check-alignment.js` on every changed screen (see Alignment).
7. Run `npm run check:design` and `npm run check:canvas`.
