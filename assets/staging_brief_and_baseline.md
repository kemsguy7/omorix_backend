# Omorix Staging Brief (Input 4)

## Stakeholder target
- Product listing (`GET /api/products`) p95 latency must be **<= 300ms** on seeded staging data (`limit=50`, n>=30).
- Staging hostname: `https://omorix.buyinbytes.com`
- Swagger proof required: `/api-docs`

## Shared VPS constraints
- Host RAM ~1.9 GiB, no swap (`159.198.40.120`).
- Do not restart sibling PM2 processes.
- Bind Omorix only as PM2 name `omorix-api` on port `8083`.
- App path: `/var/www/omorix.buyinbytes.com/current`
- Index builds must avoid long blocking locks where possible (`CREATE INDEX CONCURRENTLY`).
- Deploy health interruption budget: under 5 seconds.

## Known brownfield issues to investigate
- `getAllProducts` loads full product rows including large `featuredImage` text.
- Multi-include joins can multiply rows.
- `categoriesId` query param is accepted but not applied.
- Startup previously used unsafe `sync({ alter: true })` patterns.

## CI/CD
- Auto-deploy on push to the staging branch only (`dawn/omorix-staging` for official).
- GitHub Actions SSH deploy + curl gates for `/health` and `/api-docs` (localhost on VPS).
- Secrets: `VPS_HOST`, `VPS_USERNAME`, `VPS_SSH_KEY`, `OMORIX_ENV_FILE`.

## Acceptance
1. Baseline p95 > 300ms shown with numbers.
2. After fix, p95 <= 300ms.
3. Live `/health` and `/api-docs` succeed (Swagger Try-it-out for products).
4. Push to branch runs Actions green (health gate).
5. `pm2 list` shows only `omorix-api` restarted.
