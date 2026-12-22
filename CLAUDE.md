## Critical principles

- **Push back on hacks.** If a request leads to a fragile workaround, say so and propose the clean solution. Never silently accept shortcuts.
- **Be critical of every decision** - naming, architecture, data flow, UX. Question whether the approach would hold up at the scale and quality bar of Shopify, Magento, IKEA, Temu, AliExpress, or Alibaba.
- **Consult official docs when unsure.** Frameworks change fast. When writing Next.js code, verify APIs and patterns against the [Next.js docs](https://nextjs.org/docs) using WebFetch - don't rely solely on training data, which may be outdated.
- **Only commit current-session changes.** When committing, only stage files changed during this session - do not commit pre-existing uncommitted changes from the working tree.

## Project Overview

**Company**: Stridon Group DOO (stridon.rs) - a tool company with an online shop at prodavnicaalata.rs.

**This repo**: Turborepo monorepo with three websites sharing components and utilities (Next.js 16, TypeScript, Tailwind CSS v4, Vercel):

| Project  | Directory        | Domain       | Theme      | Brand slug |
| -------- | ---------------- | ------------ | ---------- | ---------- |
| SG TOOLS | `apps/sg-tools/` | sgtools.rs   | Dark only  | `sg-tools` |
| DCK      | `apps/dck/`      | dcksrbija.rs | Light only | `dck`      |
| Stridon  | `apps/stridon/`  | stridon.rs   | Light only | `stridon`  |

**Purpose**: Display brand products (fetched server-side from the main platform's REST API), these sites are display-only - no cart or checkout, the core of the websites is to interest and enable dealers to sell our brands, not to push buying from prodavnicaalata.rs.

**Brand voice**: Friendly and approachable. Serbian copy uses informal "ti" form (not "Vi") - keep it casual and direct.

## Critical Rules

- **Serbian tone**: Always use informal "ti" form in Serbian copy - never formal "Vi". Keep it casual and friendly.
- **Serbian URLs**: All routes use Serbian path names (e.g., `/o-nama`, `/kontakt`, `/proizvodi/kategorije`).
- For minor straightforward changes, we don't need to build at all.
- **Type-check command**: `pnpm -C apps/dck exec tsc --noEmit` (or `apps/sg-tools`, `apps/stridon`). Do NOT use `npx tsc` - it won't resolve workspace dependencies.

## Environment Variables

- Use `NEXT_PUBLIC_` prefix for client-accessible vars
- Use `.env.local` in each app directory for local development secrets (gitignored)
- `NEXT_PUBLIC_BRAND_SLUG` - Set in each app's committed `.env.production` (`"sg-tools"`, `"dck"` or `"stridon"`)
- Key variables (same for all three):
  - `API_URL` - Base URL for the PACMS backend REST API (server-only)
  - `NEXT_PUBLIC_API_URL` - The backend address the browser calls for the newsletter, contact and B2B forms (`packages/shared/src/lib/site-forms-client.ts`). It is `https://api.prodavnicaalata.rs` in each app's committed `.env.production`. A Vercel Preview value overrides it with the staging API. The forms send no credential.
  - `NEXT_PUBLIC_CARTO_BASEMAPS_KEY` - CARTO basemap key for the `/gde-kupiti` and `/kontakt` maps, and for stridon's `/servis`; absent ⇒ every tile carries an "API KEY REQUIRED" watermark, with no error anywhere. Same value for all three apps; set in each Vercel project and each `.env.local`. Full telling: `packages/shared/src/lib/map.ts`.
  - `STOREFRONT_SERVER_SECRET` and `PACMS_SCRIPTS_API_KEY` - the Storefront API credential. `packages/shared/src/lib/storefront-client.ts` sends it on every call, `apiFetch`'s included. It sends the secret as `X-Internal-Bypass` and the Scripts' key as `X-Api-Key`, each one that is set. **With neither, the call throws before it is sent**, with an error that names both (umbrella ADR 0241). The secret is for a deployed storefront only: set in the dck, sg-tools and stridon Vercel projects, and Cloudflare turns it into the edge marker, so it means nothing on loopback or a local backend. Every other caller (a local build, the nightly, a test suite) sets `PACMS_SCRIPTS_API_KEY`. **Put the Scripts' key in each app's `.env.local`, or a local build fails at its first read.** A key also gets its own rate-limit bucket, and the rate limit is why a local build needs care: `generateStaticParams` here returns every product (314 on sg-tools, 137 on dck at the 2026-10-02 build; category and tag pages render per request), so one `next build` is hundreds of reads against the production API; before every read carried a credential they were anonymous, enough that the *next* build 429s mid-prerender and fails with an `ApiError` stack pointing at `api.ts`. Cost us a build on 2026-08-03. **A credential being set is not sufficient locally: a bare `pnpm build` runs both apps concurrently and still 429s** (observed 2026-08-05, both `.env.local`s populated) — and the retry inside the rate-limit window fails again, the second time as an opaque `Failed to collect page data` with the status swallowed, which reads even more like a code bug. Verify with `pnpm turbo build --filter=<app>` one app at a time.

## Tests

Two lanes, and only two — `pnpm test` (hermetic) and `pnpm test:integration` (live).

- **`pnpm test`** — everything except `*.integration.test.ts`. No network, no secrets; it is the command everyone types, so it must stay runnable on a plane. The exclusion sits in each workspace's `test` / `test:watch` script rather than in `vitest.config.ts`, because a config-level `exclude` also hides those files from dck's `vitest run integration.test` filter, leaving the live lane selecting nothing. Every workspace carries it, including the ones with no integration test yet — that is what makes a newly added one land outside this lane by default.
- **`pnpm test:integration`** — dck only; real HTTP against the production PACMS backend.

A component test (dck's `warranty-form.test.tsx`) runs in the `pnpm test` lane. The file sets `// @vitest-environment jsdom`. It drives the form with Testing Library and mocks the server action. It uses jsdom, not a real browser as pa-storefront does. So the lane needs no browser install, and stays fast and offline.

**Never fold the integration tests back into `test`, and never add `PACMS_API_KEY` to `apps/dck/.env.local` to "fix" a red run.** `warranty-registration.integration.test.ts` POSTs *real* warranty registrations; with the key present, every `pnpm test` — and every save under `test:watch` — writes rows to production. Until 2026-08-03 the root `test` lane did exactly this and was permanently red for anyone without the key, which is the only reason nobody had the key.

Both halves are enforced rather than merely documented, by `apps/dck/__tests__/test-lane-wiring.test.ts`: it fails if a workspace runs vitest without the exclusion, and if a package holds an integration test but defines no `test:integration` script. The second case is the quiet one — turbo resolves a task a package doesn't define to `<NONEXISTENT>` and skips it without error, so that test runs in no lane at all while still counting as coverage in `api-contract-coverage.test.ts`.

The integration tests **throw** rather than `skipIf` when `PACMS_API_KEY` is missing. That is deliberate: a skip makes the CI job green when the secret is missing or rotated (see `apps/dck/__tests__/api-contract-coverage.test.ts` for the outage this suite exists to catch).

## Preflight — the same checks run locally and in CI

`pnpm preflight` = `turbo lint test`, ~6s cold. `.githooks/pre-push` runs it on every push, and the root `prepare` script arms the hook (`git config core.hooksPath .githooks`) on `pnpm install`. `core.hooksPath` is local config that does not travel with a clone, so a hook nobody installed is a file rather than a gate; hanging it off the one step you cannot skip removes that failure mode. Bypass a known-safe push with `git push --no-verify`. pa-storefront could adopt the same one-liner (it has a root `package.json` and still uses a manual `scripts/setup-hooks.sh`); **pa-cms genuinely cannot** — no root node install, so a .NET-only contributor would never run it.

The hook must never run `test:integration` (see above — it writes to production). It is also not the enforcement point, because a hook is one `--no-verify` away from silence. The Merge queue is: it runs `lint`, `unit` and `workflow policy` from `.pre-push-checks.json` on the merged tree before the push, each as its own check, and each names its Failing items (umbrella ADR 0377 decision 2). They are separate because turbo halts `preflight` on the first failing task, and a lint error must not hide the test result. `test.yml` still runs `lint` and `unit` on a pull request. The integration tests are the manifest's Queue exception: they need secrets, so `test.yml` runs them after the push to main and nightly. Lint ran nowhere in CI until 2026-08-04, and all three apps now lint with `--max-warnings=0`; without it the warning tier is decorative, which is how `ComboboxChipsInput` sat destructuring `children` and dropping it. **Known gap:** `turbo lint` only reaches the three apps — `packages/{shared,ui,brand-config,i18n}` define no `lint` script, so the shared code every app depends on is still unlinted. Closing it means an eslint config per package (or a shared `@brand/eslint-config`, the shape pa-storefront uses).

## Architecture

### Monorepo Structure

```
├── turbo.json                    # Turborepo task config
├── package.json                  # Root workspaces config
│
├── packages/
│   ├── brand-config/             # @brand/config - BrandConfig interface + per-brand values
│   ├── ui/                       # @brand/ui - shadcn/ui primitives (brand-agnostic)
│   ├── shared/                   # @brand/shared - shared components, lib, types, styles
│   └── i18n/                     # @brand/i18n - locale settings + next-intl request config (stridon only)
│
└── apps/
    ├── sg-tools/                 # Thin app shell (dark theme)
    ├── dck/                      # Thin app shell (light theme)
    └── stridon/                  # Parent-company site (light theme, no product catalog)
```

### Package Responsibilities

**`@brand/config`** (`packages/brand-config/`): Brand configuration contract. Call `getBrandConfig()` to get brand-specific values (logo, URLs, colors, email config, etc.) resolved via `NEXT_PUBLIC_BRAND_SLUG`. Its `next-config.ts` holds `baseNextConfig`, which every app's `next.config.ts` spreads.

**`@brand/ui`** (`packages/ui/`): All shadcn/ui primitives (button, input, accordion, etc.). Self-contained with its own `cn()` utility. Brand-agnostic - uses CSS custom properties that resolve per-app theme.

**`@brand/shared`** (`packages/shared/`): All shared components (~50), utilities (`api.ts`, `utils.ts`, `categories.ts`, `geo.ts`, `metadata.ts`), types, hooks, schemas, OG image utilities, and base CSS.

### App Shell Contents (what stays per-app)

Each app (`apps/sg-tools/`, `apps/dck/`) contains only (stridon is bilingual and laid out differently, see `apps/stridon/CLAUDE.md`):

- `app/globals.css` - Theme OKLCH tokens (dark vs light)
- `app/layout.tsx` - Viewport, structured data, body class
- `app/page.tsx` - Homepage composition
- `app/**/page.tsx` - Route pages (thin, compose shared components)
- `app/api/og/route.tsx` - Brand-specific on-demand OG image route (query-param driven; wired via `buildOgImageUrl` in shared `metadata.ts`)
- `components/hero.tsx` - Brand-specific hero (SG has decorations/badges, DCK has dashboard)
- `constants/` - Brand-specific content strings, links, dealers
- `lib/og/` - Brand-specific OG templates, logo SVG, color constants
- `public/` - Brand-specific assets (logos, images)

DCK additionally has: `app/produzetak-garancije/`, `components/warranty/`, `lib/schemas/warranty.ts`

### Brand Config Injection

Three patterns for consuming brand-specific values in shared code:

| Pattern               | When                                     | Example                                            |
| --------------------- | ---------------------------------------- | -------------------------------------------------- |
| `getBrandConfig()`    | Server components needing brand identity | `footer.tsx` reads logo, `api.ts` reads brandSlug  |
| Props from app pages  | Content arrays that vary per brand       | `<Stats stats={STATS} />` from app's `constants/`  |
| CSS custom properties | Theming (colors)                         | `bg-primary` resolves via each app's `globals.css` |

### Import Aliases

| Alias             | Resolves to                                               |
| ----------------- | --------------------------------------------------------- |
| `@/*`             | App root (e.g., `@/constants/links`, `@/components/hero`) |
| `@brand/config`   | `packages/brand-config/src/`                              |
| `@brand/ui/*`     | `packages/ui/src/*`                                       |
| `@brand/shared/*` | `packages/shared/src/*`                                   |

### Route Structure (dck and sg-tools)

| Route                              | URL                            |
| ---------------------------------- | ------------------------------ |
| `app/page.tsx`                     | `/`                            |
| `app/o-nama/`                      | `/o-nama`                      |
| `app/kontakt/`                     | `/kontakt`                     |
| `app/gde-kupiti/`                  | `/gde-kupiti`                  |
| `app/proizvodi/kategorije/`        | `/proizvodi/kategorije`        |
| `app/proizvodi/kategorije/[slug]/` | `/proizvodi/kategorije/[slug]` |
| `app/proizvodi/[slug]/`            | `/proizvodi/[slug]`            |

DCK also has: `app/produzetak-garancije/` → `/produzetak-garancije` (with 308 redirect from the old `/registracija-garancije` URL)

### Key Patterns

**Server vs Client components**: Most section components are plain server components; a component is a client component (`"use client"`) only where it needs interactivity.

**Rendering: full SSR, no `cacheComponents`**: every page shows its content with JavaScript off, the way prodavnicaalata.rs does. One rule per line, each with the check that enforces it.

- No `cacheComponents` and no `"use cache"`; a route is static (ISR) or dynamic, never both. Guard: `apps/dck/__tests__/ssr-guard.test.ts`.
- No content or metadata inside `<Suspense>` (a whole page included, even for its `notFound()` 404), under a `loading.tsx`, or behind `next/dynamic` or `React.lazy`, except the content-free widgets on the guard's allowlists. Guard: `apps/dck/__tests__/ssr-guard.test.ts`.
- `htmlLimitedBots: /.*/` stays in `packages/brand-config/src/next-config.ts` and is never narrowed to bot names. Guard: `apps/dck/__tests__/ssr-guard.test.ts`.
- `apiFetch` sends every PACMS read with its revalidate and tag, so it is cached in the fetch Data Cache. Guard: `packages/shared/__tests__/api-availability.test.ts`.
- The Data Cache is never purged by hand. Guard: none.
- A section the route is not about catches its own PACMS read and renders without it (`top-products.tsx`); the entity and a listing's grid let it throw. Guard: none.
- A client component reads nothing during render that differs between server and browser and never sets state in an effect; defer it to an event handler or `useSyncExternalStore`. Guard: `pnpm lint` (`react-hooks/purity`, `react-hooks/set-state-in-effect`), apps only, since `packages/` have no lint yet (see Preflight).
- Every page is prerendered whole, except the ones on `DYNAMIC_PAGES`. Guard: `scripts/assert-static-html.mjs`, after each app's `pnpm run build`.
- Prerendered HTML holds all its content without JavaScript: no Suspense fallback, no client-rendered boundary beyond `CLIENT_ONLY_ALLOWED` (`scripts/client-only-allowed.mjs`), no inline `opacity:0` except on an `aria-hidden` decoration, and `<title>` in `<head>`. Guard: `scripts/assert-static-html.mjs`.
- On Vercel each app builds with `pnpm run build` (`buildCommand` in its `vercel.json`). Guard: `apps/dck/__tests__/assert-static-html.test.ts`.

**OpenGraph images**: served on demand from a single per-app route handler (`app/api/og/route.tsx`) that reads title/type/image from query params — not the per-route `opengraph-image.tsx` file convention (removed; it prerendered one image per entity at build, fanning out backend fetches until they timed out). Pages declare their OG URL via the metadata helpers (`buildOgImageUrl` in `metadata.ts`). Product images are passed as raw URLs from trusted hosts (R2 + the legacy `media.prodavnicaalata.rs`, enforced by `isTrustedImageUrl`); satori fetches them at request time and the result is CDN-cached for a year.

**Layout wrapper components** (in `@brand/shared`):

- `Wrapper` - Max-width container (`lg:max-w-7xl`) with responsive padding

**Serbian content**:

- dck and sg-tools: all Serbian strings are hardcoded directly - no i18n framework. stridon is bilingual through next-intl; its rules are in `apps/stridon/CLAUDE.md`
- Structured data arrays live in per-app `constants/content.ts`
- Navigation labels in per-app `constants/links.ts`

## PACMS Backend Dependency

This repo depends on the **PACMS** platform (`c:\Users\user\Documents\Projects\PACMS`) for several backend services:

**Product data**: `API_URL` points to the PACMS backend (`/api/Storefront/*` endpoints). All product, category, and sitemap data is fetched from there via `packages/shared/src/lib/api.ts`. Every call goes through `storefrontApi()` in `storefront-client.ts`, an `openapi-fetch` client typed from `packages/shared/src/types/api.ts`, so a route or field that pa-cms removes fails `pnpm typecheck` at the call that uses it. Only the Consumer types module writes `api.ts`, from the description that production runs (`consumer-types.json`, umbrella ADR 0299); there is no script here that makes it. A Storefront API address (`/api/Storefront`) appears only in that file and in `storefront-client.ts`, outside a test: the lint rule `packages/shared/eslint/storefront-address.mjs` refuses it anywhere else in the apps, so that no caller sends a request without its credential.

Every request `apiFetch` sends is bounded by `packages/shared/src/lib/request-budget.ts` (Next's own refresh of an expired Data Cache entry is not: see the comment on `signal` in `api.ts`), and `apiFetch` takes the tier as a **required** argument so a new fetcher can't inherit a silent default: `critical` (4s) for the entity a route is *about* (product/category/tag by slug — its absence means the page can't render) and for a listing route's grid, `auxiliary` (2.5s) for everything else, whose reader decides what a failure means (a section renders without it, see "Rendering" above). Build and dev serve lift to 60s; that lift is not optional, since a build prerenders every product page against a possibly-cold backend. Two rules when touching this: the `try/catch` around the client call in `apiFetch` must keep reporting aborts (a timeout produces no `Response`, so the `!response.ok` branch can never see it — without the catch, a stalled backend degrades a section with *nothing* in Sentry), and an availability failure must never become `null` (only a resolved 404 may), or a timeout caches a healthy URL as gone and invites Google to deindex it. Both pinned by `packages/shared/__tests__/api-availability.test.ts`.

**A missing PACMS image is `null`, and the absent branch renders `<ImagePlaceholder>`** (`@brand/ui/image-placeholder`) — never a URL, never an empty box. PACMS deleted its stored `default.jpg` sentinel in August 2026 (pa-cms `cc00612c`; rationale in that repo's `Backend/CLAUDE.md` → "Image absence is null, never a placeholder row"), so `imageUrl` really is null now and the `&&` guards written for it were leaving blank tiles. Users: `product-card`, `category-card`, and both sites in dck's `product-autocomplete` (the 64px selected-product preview and the 40px combobox row — fixed-size, so they size via `className` rather than `fill`). Two deliberate non-users, don't "finish the job":

- **`tag-card`** fills with `tag.color`, which is non-nullable on `StorefrontTagDTO` — a designed campaign tile carrying the tag's own data, not missing photography.
- **`product-gallery`** keeps a visible „Nema slike" label: a gallery has no adjacent link text naming the product, so a silent grey frame reads as a failed load. Same exception pa-storefront's PDP gallery makes.

**In dck, sg-tools and `packages/shared`, of the 16 `next/image` files, 8 render remote PACMS URLs and 8 render local assets — do not reach for "most of them are local", which is how the autocomplete pair got missed on the first pass.** The remote 8: the six named above (`product-card`, `category-card`, `tag-card`, `product-gallery`, `product-autocomplete`, plus `catalog-card`) and two that need no guard for a checked reason — `media-lightbox` renders `item.url` from a list that cannot contain a null, and the tag page's `bannerMediaUrl` is guarded at block level, where absence correctly means no banner section at all. `catalog-card` is unguarded because `previewImageUrl` is `[Required]` on `StorefrontCatalogDTO` and catalogs are admin-uploaded, never synced.

**Nothing mechanically enforces any of this, and the two obvious guards are both wrong here.** A shared `Image` wrapper is what pa-storefront uses, but its wrapper exists primarily for `overrideSrc` (pinning the raw media URL as the crawler-visible `src`, a channel worth ~14.7% of its organic clicks) and it couples image-presence to an eager-loading budget — the null branch there is a *rider* on a wrapper that had to exist anyway. This repo has zero `overrideSrc` usages and no such budget, so a wrapper here would carry one job that TypeScript already forces at every nullable site. A `no-restricted-imports` lint ban is blocked for a different reason: `turbo lint` only reaches the three apps (see Preflight above — `packages/{shared,ui,brand-config,i18n}` define no `lint` script), so a ban would cover 2 of the 8 remote sites and miss the six in `packages/shared` where the cards actually live. Standing up per-package eslint is the prerequisite for ever revisiting it. Until then: check the field's nullability in `packages/shared/src/types/api.ts` and branch.

**Forms**: the newsletter, contact and B2B forms post from the browser to the backend's anonymous form actions, through `packages/shared/src/lib/site-forms-client.ts` alone (umbrella ADR 0301). The backend commits an outbox message and answers at once, and sends to Brevo after the commit. Each form sends its site (`formSite` in brand-config). The backend keys the site's Brevo list, sender, inbox and subject by it (pa-cms `Market:FormSites`). A brand with `hasNewsletter: false` (stridon) shows no newsletter form. A form shows its own message for each outcome, never the backend's text, which uses the "Vi" form.

**Error reporting**: Errors are captured by `@sentry/nextjs` and sent to Sentry (email alerts configured per-project). Implementation:

- `apps/*/instrumentation.ts` - `onRequestError` via `Sentry.captureRequestError`
- `packages/shared/src/lib/report-error.ts` - `reportError()` via `Sentry.captureException` for explicitly-caught errors

**Warranty extension** (DCK only, user-facing name "Produžetak garancije"): `apps/dck/app/produzetak-garancije/actions.ts` submits warranty forms to `/api/Storefront/SubmitWarrantyRegistration` through `postWarrantyRegistration` in `storefront-client.ts`, with DCK's own key `PACMS_API_KEY` as `X-Api-Key`: the action's `[AuthGuard]` authorizes the key itself, beyond the Storefront gate. Each submit carries a `formId`, a GUID. The form makes it at the first submit and clears it after a success. PACMS saves one registration for each `formId`, so a double tap or a retry makes no second one. Backend endpoint name remains `SubmitWarrantyRegistration` — internal identifiers (`submitWarrantyRegistration`, `WarrantyForm`, `warrantySchema`) were intentionally not renamed.

**Shared patterns with PACMS storefront** (`c:\Users\user\Documents\Projects\PACMS\pa-storefront`): Both repos use the same Sentry instrumentation pattern, and the same `report-error.ts` utility structure. When adding cross-cutting features (error handling, auth, caching), check the PACMS storefront for existing patterns to replicate.

**Vercel deployment**: All projects (dck, sg-tools, pa-storefront-ba, pa-storefront-rs) are managed under one Vercel team. Credentials and project IDs are in the PACMS repo at `.claude/skills/prod-vercel/skill.md`.

## Domain Map

- `sgtools.rs` - SG TOOLS brand site (`apps/sg-tools/`)
- `dcksrbija.rs` - DCK brand site (`apps/dck/`)
- `stridon.rs` - Parent company site (`apps/stridon/`) - Stridon Group DOO
- `prodavnicaalata.rs` - Online shop (where users buy products)
