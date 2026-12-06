# VeriSlí Advisor Portal launch contract

## Release state

The portal implementation and its Core API contract are in the three open pull requests: website #5, Core #160, and mobile #326. They are ready for review, but the feature is not live until the PRs are merged and the required migration, Auth0 SPA configuration, public website settings, and deployment steps are completed.

The site has no demo or fallback data. It uses Auth0 Universal Login through the official SPA SDK with Authorization Code + PKCE and in-memory token cache. It requests a Core API token and sends it as a Bearer token. Core enforces verified email, invitation email matching, current farm membership, resource ownership, and report publication state.

## Public browser configuration

Set `advisor/config.js` to the exact production Core Auth0 values. These identifiers are public; never add an Auth0 client secret, Management API secret, database credential, AWS key, or S3 credential to GitHub Pages.

```js
window.VERISLI_ADVISOR_CONFIG = Object.freeze({
  auth0Domain: "<the exact AUTH0_DOMAIN used by VeriSlí Core, without https://>",
  auth0ClientId: "<public Auth0 Single Page Application client ID>",
  apiAudience: "<the exact AUTH0_AUDIENCE/API Identifier used by VeriSlí Core>",
  apiBaseUrl: "https://fyvncg4e3x.eu-west-1.awsapprunner.com"
});
```

The Auth0 domain, SPA client ID, and API audience remain blank until the same production tenant/connection and API audience used by Core are confirmed and the browser SPA client is created. Once available, filling these public values belongs in the existing website PR or a small follow-up website PR. Do not put secrets in browser configuration.

## Auth0 dashboard settings

Create a public Single Page Application in the same Auth0 tenant and enable the same user database/connection used by Core. Request the same API audience used by Core. No browser client secret is needed.

Allowed Callback URLs:

```text
https://www.verisli.com/advisor/
https://verisli.com/advisor/
http://localhost:8000/advisor/
```

Allowed Logout URLs:

```text
https://www.verisli.com/advisor/
https://verisli.com/advisor/
http://localhost:8000/advisor/
```

Allowed Web Origins:

```text
https://www.verisli.com
https://verisli.com
http://localhost:8000
```

The repository lists `www.verisli.com` as canonical and has `verisli.com` in CNAME; retain both origins for the existing join path. Confirm the deployed redirect behavior for the `www` and apex hosts.

## Core CORS and deployment

Production App Runner should use:

```text
CORS_ALLOWED_ORIGINS=https://www.verisli.com,https://verisli.com
APP_ENV=production
```

Core only adds the local development origins `http://localhost:8000` and `http://127.0.0.1:8000` when APP_ENV/NODE_ENV is explicitly development or test. Do not use wildcard origins.

Before testing the portal:
1. Merge and deploy Core #160 before deploying website/mobile changes that use the new contract.
2. Apply `src/db/migrations/013_advisor_portal.sql`.
3. Build Core with `npm run build` and deploy the generated production bundle.
4. Run `npm run advisor:backfill-farm-names` once with secured Core environment and Auth0 Management API `read:users` permission. Existing names absent from Auth0 metadata remain null until an owner/admin saves a name in mobile.
5. Confirm private S3 read/write/delete access for the existing Core bucket; Advisor downloads stream through Core after membership checks.
6. Configure Auth0 SPA URLs and the website public values above.

## Implemented API contract

All routes below use the production Core API origin. JSON errors use `{ error, message }`; rate-limited invitation responses include `Retry-After`.

| Method and path | Contract |
| --- | --- |
| `GET /advisor/farms` | Verified-email bearer token. Returns `{ farms: [{ farmId, name: string|null, role, status: "active" }] }` for all active memberships belonging to the authenticated subject. |
| `POST /advisor/invitations/accept` | Verified-email bearer token; JSON `{ token }`. Accepts Viewer invitations only and returns `{ member, invitation, farmId }`. It never changes Auth0 `app_metadata.farmId`. |
| `GET /advisor/farms/:farmId/history` | Farm-scoped newest-first records. Supports `cursor`, `limit` (1–100, default 50), `from`, `to`, `type`, `category`, `animalId`, `animal`, `fieldId`, `location`, `q`, and `search`. Returns `{ records, nextCursor }`. |
| `GET /advisor/farms/:farmId/records/:recordId` | Returns real event/Jot data, linked structured record/Jot when present, animal IDs, timestamps, available location, and evidence metadata with farm-scoped download paths. |
| `GET /advisor/farms/:farmId/records/:recordId/evidence/:evidenceId/download` | Streams private evidence only after checking current membership and that evidence belongs to the requested record and farm. |
| `GET /advisor/farms/:farmId/reports` | Returns only reports explicitly shared with that farm and not revoked. |
| `GET /advisor/farms/:farmId/reports/:reportId/download` | Streams a private shared PDF after current membership and farm/report checks. |
| `POST /farms/reports` | Owner/Admin only. Multipart PDF upload with `title`, `periodLabel`, `createdAt`, optional `reportId`, and `file` (max 25 MiB). Called only after the farmer explicitly selects “Share with Advisor Portal.” |
| `GET /farms/reports` | Owner/Admin management list for the active farm’s explicitly shared reports. |
| `DELETE /farms/reports/:reportId` | Owner/Admin only; unpublishes the shared report for future portal reads/downloads. |
| `PATCH /farms/me` | Owner/Admin only; `{ name }` updates canonical farm name for advisor directory display. |

Every farm-scoped advisor request verifies the caller’s active membership for that exact farm. Revoked access is denied on subsequent requests/downloads. The website never uses client-supplied farm IDs as authorization proof. Reports generated and stored only on mobile remain private until the farmer explicitly publishes them.

## Invitation and mobile continuity

Existing `GET /farms/invitations/lookup?code=...` remains compatible. Lookup is informational and returns the role and canonical farm name where available; its email match result does not authorize access. Only the authenticated verified-email acceptance endpoint creates membership. Invalid, expired, cancelled/used, email-mismatch, rate-limit, and network/auth failures are handled in the portal.

The existing `/join?code=` mobile invitation page and `verisli://join?code=...` app deep link remain intact. The page offers **Continue in Advisor Portal** only for Viewer invitations; Admin invitations retain the app path.

## Invitation policy and launch test

The existing five-member maximum, pending-invitation cap, seven-day expiry, one-use/hash behavior, and trial collaboration locks are unchanged. Viewer invitations consume an existing farm seat. An invitation may be blocked when a farm is at its seat/pending-invite cap or while the inviting Owner or accepting account is covered by the existing free-trial collaboration lock. Do not bypass this policy in the portal; decide whether affected pilot farms need a separate product-policy change.

After migration and configuration, verify login/signup/logout, verified-email rejection, invite success and error cases, multi-farm switching, history filters/pagination, session expiry, revoked membership, farm-name display, report publishing/unpublishing, and authenticated evidence/report downloads using test accounts. The current PR work has not been live-tested against configured Auth0, App Runner, database, or S3 environments.
