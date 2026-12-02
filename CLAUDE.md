# CLAUDE.md

Read [AGENTS.md](AGENTS.md) for project instructions and [DESIGN.md](DESIGN.md) before any UI change. If `AGENTS.local.md` exists, read it too.

Key rules:

- The application is desktop only. Validate UI changes at desktop widths (1280px and 1440px). Do not check or build mobile or tablet layouts.
- Run Playwright tests only when asked for them in the current task, including during reviews.
- DESIGN.md is the design system. Follow its Declutter and Alignment sections on every screen: no top bar, no counts on tabs or navigation, no middle dots, plain-text statuses without dots, one line per table cell, whitespace between sections, one-line warnings with an icon, and the three action tiers.
