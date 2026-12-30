# CoSec

Company secretarial records app for Malaysian private companies. Next.js, TypeScript, SQLite.

## Run

Node 24. Run `./start.sh` (macOS/Linux) or `start.bat` (Windows), then open http://127.0.0.1:4300.

Sample data is fictional. See `docs/guide/` for usage.

Sign-in details for the sample accounts are in `.local/ACCOUNTS.md`. To change a sample password, edit it there and start CoSec again; in development mode run `npm run db:sync-accounts`.

To measure how well bulk import reads, run `npm run eval:import` after changing the model on Settings. It reads three fictional company folders and compares the results fact by fact. It uses the model, so it costs tokens.

## Bulk import

Bulk import needs a model gateway. In `.env`, set `OPENAI_API_KEY` and list the addresses the key may be sent to in `AI_GATEWAY_ADDRESSES`, then restart. Enter one of those addresses on Settings. Any other address is refused.

## Hosting

CoSec listens on 127.0.0.1 only. To let other computers use it, put a reverse proxy in front of it:

- Serve it over HTTPS and set `BETTER_AUTH_URL` to that `https://` address, then build again. This turns on secure cookies and HSTS.
- Run one web process and one background worker. Sign-in limits are counted in the web process.
- Limit request bodies to about 55 MB and close slow connections at the proxy as well.
- Disable the sample accounts on Settings, and delete `.local/ACCOUNTS.md` and `.local/accounts.json`.
- Encrypt the disk and back up the database and `STORAGE_DIR` together. Files are not encrypted by the app.
