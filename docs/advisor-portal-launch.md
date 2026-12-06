# VeriSlí Advisor Portal launch contract

## Release state

The static portal is a real Auth0 SPA client and API client, but it is **not launchable against the current Core API yet**. The production Core API origin is now set to `https://fyvncg4e3x.eu-west-1.awsapprunner.com`, as listed in the current mobile production release checklist. The Auth0 production tenant decision remains unresolved in the project docs; the known `verisli-dev.eu.auth0.com` tenant is explicitly identified as the dev tenant. Keep the Auth0 domain, SPA client ID, and API audience blank until the production Core/EAS tenant and a new browser SPA client are confirmed. The current Core server supports public invitation lookup, authenticated invitation acceptance, `/farms/me`, and ordinary per-active-farm `/events` reads. It does not currently provide an advisor farm directory, multi-farm-scoped history/evidence, or reports deliberately shared with a farm. Core's token verifier validates issuer, audience, signature and expiry; the invitation email match is enforced during acceptance, but the current request path does not establish an `email_verified` condition. Do not release the portal as a live advisor product until the required Core work and configuration below are deployed.

The portal intentionally has no demo data or fallback. Missing routes show an error/empty state; records, farms, evidence, and shared reports are never fabricated. Before consuming an invitation, it also probes the authenticated `/advisor/farms` route. A missing Advisor API therefore cannot silently accept a Viewer invitation into an unusable portal.

## Public browser configuration

Set `advisor/config.js` in the website deployment to the following values. The SPA client ID, Auth0 domain, API audience, and API origin are public identifiers. Never add an Auth0 client secret, Core secret, database credential, AWS key, or storage credential to this file or any GitHub Pages commit.

```js
window.VERISLI_ADVISOR_CONFIG = Object.freeze({
  auth0Domain: "<the exact AUTH0_DOMAIN used by VeriSlí Core, without https://>",
  auth0ClientId: "<public Auth0 Single Page Application client ID>",
  apiAudience: "<the exact AUTH0_AUDIENCE/API Identifier used by VeriSlí Core>",
  apiBaseUrl: "https://fyvncg4e3x.eu-west-1.awsapprunner.com"
});
```

The API origin is public and committed. Keep tenant-specific Auth0 values out until confirmed; the Auth0 SPA client ID is public once created, while client secrets must never be created or committed. The CSP already limits API connections to the production Core origin and limits Auth0 traffic to Auth0 hosts. Once the production tenant is confirmed, narrow the current Auth0 wildcard entries in `connect-src`, `frame-src`, and `form-action` to that exact host. Do not enable `unsafe-inline`, `unsafe-eval`, or wildcard `https:` sources.

## Auth0 dashboard settings

Use the same Auth0 tenant and user database/connection configured by production Core (`AUTH0_DOMAIN`, `AUTH0_CONNECTION`, default `Username-Password-Authentication`) and the same API Identifier (`AUTH0_AUDIENCE`). A mobile setup note asks whether production will reuse `verisli-dev.eu.auth0.com` or use a separate tenant, so verify the deployed Core/EAS values before filling the web config. Create a separate **Single Page Application** client in that tenant; the native mobile client is not a browser callback client. Enable Authorization Code with PKCE; do not create a client secret. Ensure the existing user database connection is enabled for this SPA client. Core must use a verified Auth0 email as the authoritative identity for invitation acceptance.

The website repository declares `https://www.verisli.com/` canonical, its `CNAME` is `verisli.com`, and mobile invite links use `https://verisli.com/join`. Allow both production hostnames until the apex/www redirect behavior is confirmed:

**Allowed Callback URLs**

```text
https://www.verisli.com/advisor/
https://verisli.com/advisor/
http://localhost:8000/advisor/
```

**Allowed Logout URLs**

```text
https://www.verisli.com/advisor/
https://verisli.com/advisor/
http://localhost:8000/advisor/
```

**Allowed Web Origins**

```text
https://www.verisli.com
https://verisli.com
http://localhost:8000
```

**Core API CORS allowed origins** (origins only, no path):

```text
https://www.verisli.com
https://verisli.com
http://localhost:8000
```

The GitHub Pages domain currently listed in `CNAME` is the apex host. Verify that `https://www.verisli.com/advisor/` resolves/redirects to the configured canonical callback before enabling production sign-in. When using another local port, add that exact origin and callback explicitly.

## Current Core/mobile contract observed

The checked-in mobile client reads its API origin from `EXPO_PUBLIC_API_URL`. Core currently implements:

* `GET /farms/invitations/lookup?code=<formatted-code>[&email=<email>]` (public): returns `{ invitation: { id, farmId, role, roleLabel, invitedEmail, expiresAt }, emailMatches? }`. `invitedEmail` is masked. `emailMatches` is informational only. Errors include `invitation_not_found` (404), `invitation_no_longer_valid` (409), `invitation_expired` (410), and `too_many_attempts` (429).
* `POST /farms/invitations/accept` with `Authorization: Bearer <Core API token>` and `{ "token": "XXXX-XXXX-XXXX" }`: Core compares the accepting identity's email with the invited email and returns the joined farm/member or an error such as `invitation_email_mismatch` (403). This endpoint does not currently restrict acceptance to Viewer role.
* `GET /farms/me`: a membership summary for the user's active farm, not a complete multi-farm directory.
* `GET /events?status=&activityType=` and `GET /events/:eventId`: authorized for the token's active farm; the latter currently includes attached evidence and presigned URLs. These endpoints are not sufficient for the portal because the user can belong to multiple farms and URLs must be revoked with membership access.

Invitation codes use the mobile rules: strip spaces, supported hyphens and zero-width marks; uppercase; format 12 Crockford Base32 characters as `XXXX-XXXX-XXXX`. Core also accepts existing opaque legacy tokens. URL input must extract `code` from a VeriSlí join URL before normalization.

## Core work required before launch

Implement these routes (or an equivalent versioned namespace) in Core. These are the precise contract the checked-in portal client expects:

* `GET /advisor/farms` — bearer token required; require the verified Auth0 email claim; return `{ farms: [{ farmId, name, role: "viewer" }] }` for all and only active Viewer memberships for that Auth0 subject. Return no invented farm attributes. Recheck active membership on every request. Define stable pagination if the service can return more than a practical response size; the client accepts the whole array today, so return all authorized farms or update the client and contract together.
* `GET /advisor/farms/:farmId/history?search=&from=&to=&type=&animal=&location=&cursor=&limit=50` — verify that this subject is still an active Viewer of this farm; return `{ records: [{ recordId, type, category?, title?, summary?, notes?, occurredAt?, createdAt?, fieldName?, animalName? }], nextCursor: string|null }`, newest first. Filters must be applied by Core against real event/animal/field data. No write methods should be exposed in the Advisor API.
* `GET /advisor/farms/:farmId/records/:recordId` — same farm/Viewer check; return `{ record: { recordId, type, category?, title?, summary?, notes?, occurredAt?, createdAt?, fieldName?, animalName?, location?: { latitude, longitude }|null, structuredRecord?: object }, evidence: [{ evidenceId, fileName?, kind?, contentType?, sizeBytes?, capturedAt?, location?, downloadPath }] }`. Include only real linked records and evidence metadata. Return a same-origin Core download path, never a storage key, bucket name, credential, or public object URL.
* `GET /advisor/farms/:farmId/evidence/:evidenceId/download` — stream or redirect to a short-lived private download only after checking the current Viewer membership, farm ownership of the evidence and record, and evidence publication/access state. Revoke on each request; do not rely on a long-lived cached presigned URL.
* `GET /advisor/farms/:farmId/reports` — same authorization; return only reports explicitly published/shared for that farm, `{ reports: [{ reportId, title?, periodLabel?, sharedAt?, fileName?, downloadPath }] }`. Mobile-local generated PDFs must never appear unless the farmer deliberately shared them.
* `GET /advisor/farms/:farmId/reports/:reportId/download` — same request-time farm membership and shared-report checks; stream/redirect securely.

Core must reject non-Viewer invitations from the Advisor acceptance path (the portal checks lookup role for good UX, but that is not authorization), reject unverified email before invitation acceptance, enforce email matching from verified token claims, and return clear 401/403/404/410/429 errors. All Advisor routes are read-only and must reject writes. Removing a Viewer in mobile Farm Sharing must cause directory, history, detail, evidence, and report requests/downloads to fail immediately. Add CORS preflight and expose only required headers; allow `Authorization` and `Content-Type`, and allow `GET, POST, OPTIONS` (POST only for existing invitation acceptance).

## Invite page and mobile continuity

The existing `/join?code=` page still displays the invite code and preserves its `verisli://join?code=...` button. It now performs the existing public invitation lookup and shows **Continue in Advisor Portal** only when Core returns `invitation.role === "viewer"`. If lookup is unavailable, the established app invitation path remains visible. Admin invitations remain app-only.

## Portal behavior and security

The official Auth0 SPA SDK uses Authorization Code + PKCE and its in-memory cache; no access token is written to localStorage. The pending invitation is held in tab-scoped `sessionStorage`, removed from the address bar with `history.replaceState`, and cleared after acceptance or terminal invite errors. `Referrer-Policy: no-referrer`, `noindex`, a restrictive CSP, DOM `textContent` rendering, authenticated API calls, and blob downloads are enabled. Core remains the authorization boundary; client-side role checks only guide the interface.

After Core routes and public config are deployed, verify sign-in/signup/logout, verified-email rejection, invitation states, multiple farms, filters/pagination, changing farms, session expiry, revoked access, and authenticated evidence/shared-report downloads against real accounts before launch.
