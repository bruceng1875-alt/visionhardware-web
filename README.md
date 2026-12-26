# Vision Hardware — Website Preview

## Local development

The phase-two audit starts from main commit `0d2cb5d8e09402f4e0a4a957b510c117a5febf72`.
Use a separate development branch; pushing main can trigger the production Cloudflare build.

With Node.js 24 available, run `node scripts/preview.mjs` and open
`http://127.0.0.1:8787`. The local RFQ uses fictional data, SQLite storage and
simulated notifications; it needs no npm packages. See `docs/rfq-local-v1.md`.
It does not emulate live Turnstile, real email delivery, or production performance. Use Wrangler local testing
and a separately configured staging Worker before releasing those integrations.
Do not run the production deploy script for previews.

See `docs/phase2-plan.md` for the source audit and implementation gates.

B2B garment accessories and hardware website, hosted on Cloudflare Workers.

This is a design preview. Product illustrations are conceptual, company information requires approval, and online inquiry submission is not active.

## Deployment

The Cloudflare Worker is named `visionhardware-web` and uses `src/index.js` as its entry point. Connect this GitHub repository to the existing Worker in Cloudflare Builds; deploy command: `npx wrangler deploy`.

The preview intentionally uses `noindex,nofollow` until the client has approved the content and the site is ready to go live.

## Continuous deployment

Cloudflare Workers Builds is connected to this repository, tracking the `main` branch. The deployment command is `npx wrangler deploy` and the worker name is `visionhardware-web`.

The site is still a client-review preview. Before public launch, replace illustrative products, confirm company details, activate and test inquiries, and remove the `noindex` directive only after approval.

## Content Studio — local preview, 2026-12-26

Start `PORT=8792 node scripts/preview.mjs` (PowerShell: `$env:PORT='8792'; node scripts/preview.mjs`) and open http://127.0.0.1:8792/studio/ . The server binds only to loopback. Uploads are durable in `.local/media-files/`; metadata is in the separate `.local/media.sqlite`. These paths are ignored by Git. Back up both together.

Supports image/video upload, category/platform labels, captions, search, draft/ready/archive states, original download, file replacement and explicit website publication. Images up to 20MB (JPEG/PNG/WebP/GIF); videos up to 40MB (MP4/WebM). Filename and declared MIME alone are not trusted; file signatures and streamed size limits are checked. Video byte-range requests are supported.

Publication uses a snapshot: editing or replacing a published asset does not expose the new file or caption until an administrator republishes it. Unpublish or archive withdraws it from the public endpoints. No permanent deletion UI exists; historical objects remain private. Platform tags do not automatically post to social networks. The local preview includes three demonstration uploads from existing project assets and one local-only publication.

Public website integration: published items appear in a new home-page section and `/updates/`. Drafts are excluded. Administrative pages, files and APIs are `noindex` and `no-store`. Media functionality is disabled unless `MEDIA_ENABLED=true`, `MEDIA_DB` and `MEDIA_BUCKET` exist; existing production settings have not been changed. The production site is still running the previous release.

Cloud deployment prerequisites (not provisioned by this change):

Administrator confirmed on 2026-12-26: `fnegmeixu07@gmail.com`. The allowlist is recorded in production and staging configuration; media remains disabled until private storage and Access authentication are provisioned and verified. Cloudflare CLI login expired during deployment preparation and requires renewed browser authorization.

1. Confirm the administrator email allowlist. Create a separate private R2 bucket (no r2.dev/public bucket/custom bucket domain) and a separate D1 database with `media-migrations/0001_library.sql`. Keep them isolated from RFQ.
2. Protect both `visionhardware.net/studio*` and `visionhardware.net/api/media*` with one Cloudflare Access application allowing only those administrator emails. Do not protect the entire public website. Unprotected `workers.dev` URLs still fail authentication at the Worker.
3. Set `MEDIA_ACCESS_ISSUER=https://<team>.cloudflareaccess.com`, `MEDIA_ACCESS_AUD=<application audience>`, `MEDIA_ADMIN_EMAILS=<confirmed emails>`, bind `MEDIA_BUCKET`/`MEDIA_DB`, then set `MEDIA_ENABLED=true`. The Worker validates RS256 JWT signatures, issuer, audience, expiry and the explicit email allowlist using pinned `jose`. It does not trust identity headers alone. The JWT is checked directly because the existing Static Assets router does not propagate `ctx.access`.
4. Validate in the isolated staging environment first: allowed/denied login, private uploads, images, actual video playback/range requests, edit/replace snapshot isolation, publish/unpublish, archive/restore, and production-site integration. Do not enable a public upload endpoint without authentication.

Validation: 33 Node tests and Wrangler dry-run passed. Browser checked batch upload, editing and explicit publication to the local preview. Large-file behavior and real Access/R2/D1 integration still need staging verification.

Access references: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/ and https://developers.cloudflare.com/workers/configuration/cloudflare-access/ .

## Production release — 2026-11-17

The supplied company/product content is now deployed to visionhardware.net: 22 product families, 56 reference pages, WebP images and company contact details. Production quotations currently use the company email link; the online form and automatic notifications remain isolated in staging until verified production sending and privacy processing are configured. Search indexing remains disabled pending SEO release review.

Production Worker version: 617e64ec-8b08-4f6d-8979-f5ccf2ad6ea2. Validation: 25 Node tests passed. Static assets are configured in wrangler.toml for subsequent GitHub deployments.


## Search readiness — 2026-11-21

Production indexing is enabled only on https://visionhardware.net with SEARCH_INDEXING=true. Sitemap: /sitemap.xml (82 canonical pages); crawler rules: /robots.txt. Staging, workers.dev mirror, quote page, empty category and errors stay noindex. Page descriptions and canonicals are generated from real content. Google Search Console submission is deferred at user request; no claim of Google indexing is made.

Header contact shortcuts use the supplied company email, phone and user-confirmed WhatsApp +86 13559419353. Other social profiles remain unconfigured until their real URLs are supplied.
