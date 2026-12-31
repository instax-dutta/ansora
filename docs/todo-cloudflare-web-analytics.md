# TODO: Cloudflare Web Analytics provider

Status: open. This is a platform task, not a deployment-specific change. Do not
hard-code any domain, account ID, token or content repository.

## Goal

Add Cloudflare Web Analytics as a second analytics provider alongside Umami, so
a deployment proxied through Cloudflare can:

- read its Real User Monitoring (RUM) data in **Admin -> Analytics**;
- optionally emit the Cloudflare Web Analytics beacon on public pages.

Analytics stays opt-in. An unconfigured deployment and an existing Umami
deployment must behave exactly as they do today.

## Current state

- `src/lib/analytics/provider.ts` defines `AnalyticsProvider`; only
  `providers/umami.ts` exists.
- `resolve.ts`, `content/types.ts` and the admin setup card assume Umami's
  shape: provider enum is `none | umami`, config has `websiteId`, `baseUrl`,
  `reportBaseUrl`, and the tracker URL is derived as `${baseUrl}/script.js`.
- `src/components/AnalyticsScript.tsx` emits Umami's tracker tag with
  `data-website-id` and `data-exclude-search`.
- `next.config.ts` derives one analytics origin from
  `ANALYTICS_SCRIPT_ORIGIN` / `ANALYTICS_BASE_URL` and adds the same origin to
  both `script-src` and `connect-src`. The policy is compiled at build time and
  reported through `ANSORA_ANALYTICS_CSP_ORIGINS`.
- `STATIC_EXPORT=1` removes `/admin` and `/api`, so the Insights dashboard only
  exists on a server build. The public tracker still ships in a static build.

## Cloudflare Web Analytics facts to design around

- Reporting API is the account-scoped GraphQL Analytics API at
  `https://api.cloudflare.com/client/v4/graphql`, authenticated with a token
  that has Account Analytics Read. RUM uses the `rumPageloadEvents` dataset
  (GraphQL: `rumPageloadEventsAdaptiveGroups`).
- The RUM site object exposes both a site tag and a beacon token. Confirm which
  identifier the GraphQL dataset filters on before wiring config.
- The beacon script is
  `https://static.cloudflareinsights.com/beacon.min.js` with
  `data-cf-beacon='{"token":"..."}'`; metrics are sent to
  `https://cloudflareinsights.com/cdn-cgi/rum`.
- Cloudflare can auto-inject the beacon for proxied zones, so a deployment may
  already receive RUM data without Ansora emitting a tag. Plan for either mode
  and avoid double-counting if the manual tag is also enabled.
- Query strings are not collected, so there is no UTM or campaign reporting.
  Web Analytics reports pageviews, visits, path, referer, country, device,
  browser, operating system, load time and Core Web Vitals; it does not report
  a unique-visitor count or bounce rate.
- Data retention: unsampled for 7 days, then aggregated to about 10% for up to
  6 months. Adaptive queries expose `sampleInterval`; account for it or totals
  will read low.
- Free on all plans. Proxied sites have no site limit. The 10-site limit applies
  to domains not proxied through Cloudflare.

## Required work

1. **Reporting adapter** (`src/lib/analytics/providers/cloudflare.ts`)
   - Implement `AnalyticsProvider` over GraphQL POST requests with a hard
     timeout, same failure classification as Umami (no retry on 401/403, one
     retry on 429/5xx, sanitized errors).
   - Map pageviews, trend, top pages (`requestPath`), sources (`refererHost` /
     `refererPath`) and per-page performance. Handle `sampleInterval`.
   - Declare capabilities honestly: `campaigns: false`, `bounces: false`,
     `visitors: false`, and `entryPages: false` unless a real metric exists.
     Unsupported metrics stay `null`, never `0`.
   - Health check must not leak the token or raw upstream body.
   - Use `fetch` only; no new runtime dependency.

2. **Config and resolution**
   - Add `cloudflare` to the provider enum in `content/types.ts`, `resolve.ts`
     and `provider.ts`.
   - Add the fields Cloudflare needs (for example account ID) as additive,
     defaulted, omitted-when-empty config, or env fallbacks. Keep the API token
     in `ANALYTICS_API_KEY` only; never in `site.config.json` or a
     `NEXT_PUBLIC_` variable.
   - Preserve backward compatibility: existing configs must stay valid and
     byte-stable, and Umami's resolution path must not change.
   - The current `baseUrl` + `/script.js` + `apiBaseFor()` derivation does not
     fit Cloudflare. Branch by provider rather than overloading the Umami
     meaning of existing fields.

3. **Tracker**
   - Make `AnalyticsScript` provider-aware so Cloudflare emits the module script
     with `data-cf-beacon` token, still mounted only on public pages and still
     silent when analytics is off.
   - Respect the existing exclusion contract (`/admin`, `/api`, `/md`, feeds,
     machine endpoints). Confirm Cloudflare's default query-string behavior
     before deciding whether any extra attribute is needed.
   - Document the auto-inject plus manual-tag interaction and pick one safe
     default.

4. **CSP**
   - Cloudflare needs `https://static.cloudflareinsights.com` in `script-src`
     and `https://cloudflareinsights.com` in `connect-src`.
   - Extend the build-time allowlist mechanism in `next.config.ts` so a
     provider can contribute separate script and connect origins while keeping
     one source for the policy. Update `ANSORA_ANALYTICS_CSP_ORIGINS` and the
     setup panel's mismatch warning to cover both origins.

5. **Admin UI**
   - Add Cloudflare to `AnalyticsSetupCard` with its fields, setup guidance,
     CSP status and health check.
   - Keep existing Umami copy and behavior unchanged when Umami is selected.

6. **Docs and tests**
   - Update README env table, `.env.example`, and the relevant AGENTS docs
     (`src/lib/analytics/AGENTS.md` and root analytics rule if the CSP
     mechanism changes). Update `docs/analytics-prd.md` only if provider choices
     become a durable design record.
   - Add provider tests with mocked GraphQL responses (totals, trend, pages,
     sources, sampling, 401/403, 429, timeout, malformed body), resolve tests,
     CSP tests, `AnalyticsScript` tests and setup-card tests.

## Acceptance criteria

- [ ] With provider `cloudflare` configured and an Account Analytics Read
      token in `ANALYTICS_API_KEY`, Admin -> Analytics shows overview, trend,
      top pages, sources and per-page data for the selected date range.
- [ ] Unsupported metrics render as unavailable, not zero.
- [ ] `cloudflare` tracker or auto-inject mode can be enabled without emitting
      requests to `/admin`, `/api`, `/md` or feeds.
- [ ] CSP built with the Cloudflare provider allows the beacon script and its
      reporting endpoint, with no blanket `https:` added.
- [ ] Existing Umami and unconfigured deployments are unchanged; backward
      compatibility tests pass.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` and,
      where possible, `npm run build:static` pass.
- [ ] No secrets appear in config, logs, client bundles or error messages.

## Verify before coding

- Exact GraphQL dataset, field and filter names for RUM pageviews, visits,
  referers, paths and sampling; confirm whether the site filter uses site tag
  or beacon token.
- Whether Cloudflare exposes a defensible visits metric and whether it can be
  mapped without inventing semantics.
- API token permissions, GraphQL rate limits and errors for an
  unauthorized/account-mismatched token.
- Whether the beacon sends anything when blocked by CSP (for diagnosing a
  configured but empty dashboard).
- How the build-time CSP allowlist should represent two Cloudflare origins
  without changing behavior for single-origin self-hosted Umami.

## Non-goals

- No database, event store or in-memory counters.
- No native analytics.
- No admin dashboard in static export mode.
- No change to Umami's API contract or existing provider behavior.
