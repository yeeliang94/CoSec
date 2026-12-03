# CoSec Workspace guidebook

Open `index.html` in a desktop browser. It is a single, self-contained learning guide and works without the app or an internet connection. The link to the source pull request needs an internet connection.

The 16 chapters explain the main features for readers without technical or company secretarial knowledge. Each numbered instruction selects a corresponding prototype screen. Links within the screen open related examples. Use **Read at full size** for the original 1440px artboard, or **Browse all prototype screens** to explore dialogs, menus, empty screens and errors.

The guide does not save records, upload files, generate documents or file returns. Example field edits are temporary. Source screenshots and sample identities are fictional.

## Source edition

This edition uses the committed prototype and application code in [PR #2](https://github.com/yeeliang94/CoSec/pull/2) at `027dea1d9cbb5cccee208e64e324481257137f38`, checked on 3 December 2026. The source artboards are retained, including their existing wording and visual differences. The guide is not a claim that the canvas exactly matches every state of the running application.

The renderer evaluates the canvas components' original properties, conditional sections and shared imports. One unavailable arrow asset from the original canvas is replaced with an embedded chevron. Four additional examples use properties already supplied by the original components: the ready sign-in screen, organisation list, new organisation and completed resolution.

`source.json` records the source revision and canvas tree. `chapters.json` holds the instructions. `shell.html` holds the reader. `build.mjs` creates the distributable `index.html` and verifies that all imports, expressions, chapter references and screen links resolve.

To rebuild from the repository (with the source revision in its Git history):

```sh
node docs/guide/build.mjs
```

An optional folder argument selects another checkout. The builder reads committed Git objects, so unrelated local edits cannot enter the guide. The source revision is pinned deliberately. Review the instructions and update that pin together when making a new edition.

## Verification

- Browser checked at desktop widths of 1280px and 1440px: all 16 chapters, 75 instruction links and 126 screen examples rendered non-empty content.
- Checked screen-to-screen navigation, the screen library, full-size/fit controls, simulated-action feedback and keyboard focus. Inspected representative layouts visually.
- Source PR checks passed: type check, 77 test files containing 536 tests, production build, canvas check and design check.
- Before publication on main: the type check, all 542 tests and production build passed. The rebuilt guide matched the browser-checked copy byte for byte.
- The guide design detector reported no findings.
- Playwright tests were not run, as requested by the repository instructions.
- Not verified: native browser Back behaviour through the automation tool, every original artboard's visual details, Edge, real client data, real uploads, AI processing, document generation, mTool or SSM lodgement. This is documentation, not a live application acceptance test.
- Cross-review is skipped under the owner's documentation-only exception. No application code or original canvas was changed.
