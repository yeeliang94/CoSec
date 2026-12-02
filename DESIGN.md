# CoSec Workspace design

How every screen in this app looks and reads. Read this before you build, change or prototype any screen, tab, drawer, dialog, menu, stylesheet or prototype HTML.

This file is the whole design system. Where it is silent, the owner's general UI taste notes fill the gap (AGENTS.local.md says where they are); where the two disagree, this file wins. The live values are the `:root` variables in `src/app/globals.css`. Change a value there and here in the same commit.

The visual reference is the "CoSec Workspace design system" board in Claude Design (its link is in AGENTS.local.md). It has four boards: Foundations, Shared parts, Rules and an Example screen. Every screen of the app as built is drawn on the separate screens canvas (`design/canvas/`, see AGENTS.md).

The app is desktop only. Design and check at 1280px and 1440px wide. Never design or check phone or tablet widths.

## The feel

Restrained, precise and familiar, like a well-kept statutory register. The people using it are company secretaries working through companies, resolutions and returns. Company names, the next action and dates carry the page; everything else steps back. White working surfaces, one dark slate rail, one muted blue for actions. When in doubt, take it out.

## Colour

Use the variables, never a raw hex, in a stylesheet. `npm run check:design` fails on a raw colour outside `:root`. Adding a colour needs the owner's agreement.

| Variable | Value | Use |
|---|---|---|
| `--surface` | `#ffffff` | Page, panels, drawers, dialogs, fields |
| `--ink` | `#252b32` | Body text, values, record names |
| `--muted` | `#606972` | Secondary text, labels beside values, empty states |
| `--table-header-text` | `#65707a` | Table column names |
| `--placeholder` | `#666f77` | Placeholder text in fields |
| `--primary` | `#284b5c` | Primary button, links, section links, selected tab underline, current step fill |
| `--primary-hover` | `#1e3b4b` | Primary button and links under the pointer |
| `--action-text` | `#4f5c65` | Quiet icon actions |
| `--border` | `#e0e3e6` | Hairlines: under table headers, between panels, drawer header and footer |
| `--row-border` | `#e7eaed` | Lines between table rows |
| `--row-hover` | `#f8fafb` | Row and secondary button under the pointer |
| `--selection` | `#f0f4f6` | Chosen list item, step list hover |
| `--table-header` | `#f5f7f8` | Disabled button fill |
| `--control-border` | `#cbd1d6` | Secondary button edge |
| `--control-hover-border` | `#98a7b1` | Secondary button edge under the pointer |
| `--control-pressed` | `#e1e9ee` | Button while pressed |
| `--input-border` | `#b9c2c9` | Field, select and text area edge |
| `--focus` | `#346f99` | Keyboard focus outline, and a field's edge while it has focus |
| `--navigation` | `#1c2d39` | The left rail |
| `--navigation-text` | `#c3ced7` | Rail items |
| `--navigation-selected` | `#314656` | Current rail item |
| `--navigation-hover` | `#283c4b` | Rail item under the pointer |
| `--warning-text` | `#5f4c24` | The outlined warning icon |
| `--danger` | `#a83230` | Blocked, overdue, a failed action, a true blocker's icon |
| `--success` | `#356047` | Evidenced readiness only |
| `--overlay-backdrop` | `rgba(28, 45, 57, 0.32)` | Behind a drawer or dialog |

The rail also has `--navigation-heading`, `--navigation-muted`, `--navigation-divider` and `--navigation-focus`. Text selection uses `--text-selection` and `--text-selection-ink`. The remaining `--warning-*`, `--danger-*` and `--success-border` variables exist for older parts; do not use them for new boxes or fills.

- **Colour only where the reader must act.** Preparing, waiting, in review and complete are plain ink text. Red means blocked or overdue. Green means evidenced as ready. Nothing else is coloured.
- **No fills for emphasis.** No yellow boxes, tinted rows or coloured side rails.
- **Contrast.** Text at least 4.5:1 on its background; icons and control edges at least 3:1.

## Type

The font is the computer's own: `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` (`--font-sans`). Nothing is downloaded.

Every size is a `--text-*` role, multiplied by the reader's text-size preference (`--scale`, set on the Settings page). `npm run check:design` fails on any other font size.

| Role | Size | Weight | Use |
|---|---|---|---|
| `--text-title` | 24px | 600 | Page title (`h1`), one per page, line height 1.3 |
| `--text-record-title` | 21px | 600 | Title of a working screen (a resolution, an annual return) |
| `--text-section` | 17px | 600 | Section heading (`h2`), drawer and dialog title |
| `--text-group-heading` | 15px | 600 | Group heading inside a section, such as "Overdue" |
| `--text-body` | 14px | 400 | Everything else, line height 1.45 |
| `--text-small` | 13px | 500 | Field labels, section links, step lists |
| `--text-meta` | 12px | 400 | Table column names, the back link, registration numbers |

- The company title on a company record is 23px, and the rail's app name is 19px. These are the only sizes outside the roles.
- Two weights: 400 and 600, with 500 for labels and links. Bold is for headings and the first-column record name only.
- Sentence case everywhere: titles, tabs, buttons, column names.
- Numbers, dates and registration numbers use tabular figures. Amounts are right-aligned.
- Prose stays under about 75 characters a line. Tables may be wider.

## Space, corners, heights, depth

- **Spacing scale:** 4, 8, 12, 16, 20, 24, 32 (`--space-xs` to `--space-page`), plus 40, 48 and 56 for panel padding and gaps between sections. 8 inside a control group, 16 between related items, 24 between fields, 48 between sections in a column.
- **Page:** a 208px rail, then the content with 30px above and 32px at the sides, at most 1540px wide.
- **Corners:** 3px for rail items, 4px for every control and panel (buttons, fields, menus), 6px for dialogs. No pills and no circles beside rectangles.
- **Heights:** 36px for buttons, 40px for fields and selects, at least 42px for rail items. Text areas set their own height. Anything holding text uses `min-height`, so larger text never gets cut.
- **Depth is flat.** Panels have no shadow and usually no border. Only things that float get a shadow: a drawer (`-12px 0 38px rgba(0,0,0,.12)`) and a dialog, menu or popover (`--shadow-menu`). A dimmed backdrop, never blur.

## Layout

- **Shell.** The dark rail on the left, no top bar. Rail order: Resolutions, Annual returns, Companies, People, Documents, with Settings, the signed-in person and Sign out at the foot. Pages start with their title.
- **Page header.** A back link (12px, muted, with an arrow), the title, and for a company its registration number. Actions sit on the right of the title. Nothing else: no subtitle, helper text, tags or warnings between the title and the tabs.
- **Record pages** (a company): header, horizontal tabs, then a main column and a details panel separated by one hairline (48px gap, 40px panel padding). Company tabs: Overview, People, Shares, Charges, Annual returns, Resolutions, Documents, Resolution settings, History. The tab lives in the address (`?tab=shares`).
- **Working screens** (writing a resolution, editing wording or a layout, filling an annual return) fill the window. The rail narrows to 56px icons with a button to widen it. The page does not scroll; each panel scrolls on its own.
- **Resolution writing:** a 480px working panel beside a live preview that is always visible. Steps across the top: Details, Wording, Answers, Signers, Finish. Back and Continue in a fixed bar at the bottom.
- **Annual return:** a 220px step list on the left (Filing information, A to G, Check and download), the step in the middle, Back and Continue in a fixed bar. Missing particulars open a drawer that saves to the source record.
- **People:** a 380px list beside the chosen person.
- **Template editors:** Fields on the left, the wording in the middle, tabs Preview, Settings and Versions on the right.
- **Forms** follow one reading line, at most 640px wide (`--form-measure`), labels above fields. Put two fields side by side only when they are one decision: Role and From, Minimum and Maximum. Names, addresses and long answers stay full width; dates and numbers are as wide as their content.

## Shared parts

One part per job. Reuse it before making a new one. If you add a part or change one, update this table and the board in the same change.

| Need | Use | Notes |
|---|---|---|
| The one main action | `button.primary` | Primary fill, white text, 36px. At most one per page or drawer. |
| Another action that changes something | `button` (secondary) | White, `--control-border` edge, 36px. In-section saves use this. |
| Going somewhere or opening detail | `.section-link` | 13px, weight 500, primary colour, small chevron after it. Links in a page header are section links, never outlined buttons. |
| An action inside text or a row | `.text-button` | Primary-colour text, no box. |
| Icon-only or low-key action | `button.quiet` | No edge or fill until hovered. Needs an `aria-label`. |
| Back to the list | `BackLink` (`.back-link`) | 12px, muted, arrow first. One per page, above the title. |
| Page title and actions | `PageHeader` | Title left, actions right. |
| Views of one record | `Tabs`, `TabPanel` | Words on one line over a hairline. The chosen tab is ink, weight 500, with a 2px primary underline. Arrow keys move between tabs. No counts. |
| Rows of records | `table` | No header fill: 12px muted column names with one hairline under them, hairlines between rows, a faint hover. First and last columns flush with the section edge. One value per cell. |
| A row's other actions | `RowMenu` | One More actions menu (Copy, Hide, Archive) per row. |
| A state | Plain text | In its own column or labelled field. No dot, pill, badge or box. Red only for blocked or overdue, green only for evidenced readiness. |
| Something needs attention | `WarningLine` (`.warning`) | One line of normal text, the outlined warning icon in front, a section link at the end. Red icon only for a true blocker. Sits at the top of the content it concerns, never between a title and its tabs. |
| Steps of a guided job | Step list | A plain list; the current step filled `--primary` with white text. An outlined warning icon on a step shows something is missing there. |
| Create or edit beside a page | Drawer (`dialog.drawer`) | 650px from the right, title and an icon close at the top, fixed action bar at the bottom (Cancel, then the primary), body scrolls. |
| A question that blocks | `dialog` | Labelled, takes focus, Escape closes, focus returns to the button that opened it. Buttons at the bottom right, primary last. |
| Fields | `FormFields`, `ActionForm` | Label above (13px, weight 500), 40px field, `--input-border` edge, 4px corners. Focus turns the edge `--focus` with no ring. |
| Pick from a list | `select` | Field look with a chevron 12px from the right edge. |
| Choose options | Checkboxes and radios | Rows split by hairlines, never bordered cards. A field that depends on an option appears under it, indented to its text, only while it is chosen. |
| Secondary detail | `.disclosure` (`details`) | Label in section-link style with a small chevron that turns up when open. Never the browser's triangle. |
| Key facts | `.facts` | Label and value pairs in the details panel. |
| Nothing to show | `Empty` | One plain, muted, centred sentence, with the action under it. |
| A brief result | Status live region | For an action's result only. Missing evidence stays on the page, not in a toast. |

Icons are outlined line icons, 17px, stroke 1.6, round caps and joins, `currentColor`.

## Behaviour

- **Motion is short:** 120ms for colour changes on buttons and links, 150ms for a drawer or disclosure, faster on the way out. Nothing bounces, no page entrances, no animated table rows.
- **Less motion.** The system setting and the Settings page's reduced-motion switch both turn movement off. Focus and result feedback stay.
- **Focus.** Buttons and links show a 2px `--focus` outline with a 3px gap. Fields change their edge colour instead.
- **Autosave.** Details, answers and wording save shortly after typing stops. The header says "Saving…", "Saved 5 Nov 2026, 14:30" or "Not saved". A failed save keeps what was typed and says why. Decisions (a signed copy, an outcome) keep their own save button.
- **No double submits.** A button that changes records is disabled while it works, then the page reports the real result.
- **Errors** sit next to their field and keep what was typed. A long form also lists them at the top.
- **The address names what is on screen,** so Back, Forward and reload return to it. Every browser tab title names the page first: "Companies – CoSec Workspace" (en dash).

## Alignment

Check these on every screen:

- **One left edge.** Back link, title, tabs, section headings, column names and row text share one left edge.
- **Centred on the row.** Items in a row are centred vertically, set on the row (`align-items: center`), never nudged one by one.
- **Same heights.** Controls side by side share one height.
- **Numbers right, words left.** Nothing is centred in a table.
- **Equal gaps.** Siblings get one gap set on the parent with `gap`, not margins on single items.
- **Shared top line.** Side-by-side panels start at the same height, titles on one line.
- **No one-off values.** A number off the spacing scale means the layout is wrong.

## Declutter

- **The label is the copy.** No helper text under fields, no captions under titles, no small labels above titles. If a label needs explaining, rewrite the label.
- **Say each thing once.** A title appears in one place; a status once per row.
- **No counts** on tabs, filters, rail items or group headings. One results line such as "9 companies" may sit beside a toolbar.
- **No separators made of symbols.** Never "·". Write the relationship in words, or use a comma, colon or brackets: "Director (proposed)".
- **Whitespace, not rules.** Sections are split by space (about 48px). Section headings have no underline. Never stack two lines.
- **No decoration.** No metric cards, avatar discs, coloured edges, emoji or icons beside headings.
- **One line per cell.** A second fact gets its own column. Empty cells stay blank, with no dash.
- **Three action tiers.** A primary button for the one main action, secondary buttons for other changes, section links for going somewhere. See Shared parts.

## Wording

- Professional, plain business English. Sentence case, no exclamation marks.
- Name the thing or the action: "New resolution", "Mark complete", "Download Excel". A consequential action names its object or version.
- One name per thing everywhere: reusable text is "wording", never "clause" or "paragraph". The library is "Templates", with tabs Wording, Layouts and Document types.
- An error says what happened and what to do, in one sentence.
- An empty state is a few words with no full stop: "No open resolutions".

## Dates and figures

- Dates read "5 Nov 2026": no leading zero, three-letter month, "Sep" not "Sept". Lists show the day only.
- Times read "5 Nov 2026, 14:30" in Kuala Lumpur time, with no zone. The Audit log shows date and time.
- Amounts use thousands separators and two decimals in money columns: "1,500,000.00". Share counts have no decimals.

## States to check

Check every changed screen in the browser at 1280px and 1440px in each state it has: each page and tab, each drawer, dialog and menu, the empty state, the error state, disabled buttons, keyboard focus and a larger text size.

## How screen work runs

1. Read this file.
2. Build an HTML prototype from these values and get the owner's approval.
3. Change the app code, reusing the shared parts above and the variables in `globals.css`.
4. Draw the change on the screens canvas (`design/canvas/`) in the same commit.
5. If you add a part or change a value, update this file and the design system board in the same change.
6. Run `npm run check:design` and `npm run check:canvas`.
