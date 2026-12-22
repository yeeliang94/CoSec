# CoSec

Company secretarial records app for Malaysian private companies. Next.js, TypeScript, SQLite.

## Run

Node 24. Run `./start.sh` (macOS/Linux) or `start.bat` (Windows), then open http://127.0.0.1:4300.

Sample data is fictional. See `docs/guide/` for usage.

Sign-in details for the sample accounts are in `.local/ACCOUNTS.md`. To change a sample password, edit it there and start CoSec again; in development mode run `npm run db:sync-accounts`.

To measure how well bulk import reads, run `npm run eval:import` after changing the model on Settings. It reads three fictional company folders and compares the results fact by fact. It uses the model, so it costs tokens.
