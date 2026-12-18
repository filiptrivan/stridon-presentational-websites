# PACMS data

Everything this site shows about brands and catalogs comes from the PACMS API (`API_URL`, the prodavnicaalata.rs backend). The Storefront GET endpoints are public and anonymous; no key is needed for anything here.

## Brands

`lib/brands.ts` `getSiteBrands()` is the list the site shows: the first `SITE_BRAND_COUNT` (25) brands from `getBrands()` by `orderNumber`, sorted by `byOrderNumber` from `lib/brand-order.ts` (orderNumber ascending, then id; a brand without one never counts). It feeds `/brendovi`, the homepage wall (its first `FEATURED_BRAND_COUNT`), the brand routes' `generateStaticParams`, the sitemap and the links on `/servis` and `/katalozi`. This is the repo owner's rule: the first 25 by order number. `orderNumber` is the webshop's sort key, and past the head of the list it only pushes brands down (100, 1,000,000), so taking every brand that has one listed 94.

- `getBrands()` is used because it is the only brand list that carries `orderNumber`; `getBrandCards()` (id, name, slug, logo) does not. It is one cached entry of about 850 KB shared by every consumer.
- The comparator is written out rather than inherited from API order: `/Brands` is sorted by orderNumber then id, but the brand stubs inside `/Catalogs` are not id-ordered within a tie.
- A brand page reads its brand with `getBrandBySlug()`, on the `critical` budget that `packages/shared/src/lib/request-budget.ts` reserves for the entity a route is about.
- The brand page body is the CMS `htmlDescription` through `@brand/ui` `Prose`. Many brands have none, and their page is the hero plus the shop link; the fix is CMS copy, not code.
- Logos are the CMS `imageUrl`. `BrandLogo` uses `object-contain` with padding (vendor logos are tight crops of any shape) and falls back to a wordmark cell when a brand has no image. Several CMS logos are JPEGs with a baked-in white ground, which is why logo plates stay white.
- Brand meta tags and the subtitle under the brand name are templates with the name interpolated (`Brand.meta.title`, `Brand.description`), not the CMS `metaTitle`/`metaDescription`; see `seo.md`. The `/brendovi` cards carry no blurb: the CMS `metaDescription` is the webshop's SEO copy, cut off mid-word on some brands.
- A brand slug outside the list still renders on demand if the CMS has it, since the route has no membership check. Nothing links to such a page; the one way in is the 308 from the old `/brendovi/black-and-decker` (`constants/legacy-urls.ts`), whose target `black-decker` is past the first 25.

## Catalogs

`/katalozi` reads `getAllCatalogs()` (the unscoped `/Catalogs`) and renders the shared `CatalogCardsGrid`, grouped by brand in `lib/catalog-groups.ts`, a pure function over that response plus the `getBrandCards()` logos. `__tests__/catalog-groups.test.ts` pins it.

- Groups follow the same comparator as `/brendovi`, over the brand stub each catalog carries (catalogs themselves have no orderNumber). A group links to its brand page when that brand is in `getSiteBrands()`.
- A catalog with several brands is listed under each of them (none does today, but the DTO allows it).
- Catalogs with no brand go to a trailing "Ostali katalozi" group; tagging them in the CMS moves them with no code change.
- The group anchor is the CMS slug, the same one `/brendovi/[slug]` uses, so the brand page's "catalogs" button deep-links to `/katalozi#<slug>`. The button appears only when the live data has a catalog for that brand.
- Groups use `Section className="py-10 lg:py-12"` instead of the default spacing, or twenty groups make the page four times as tall.

## Service page

`constants/service-centers.ts` holds SG Servis and `SERVICED_BRAND_SLUGS`, the brands SG Servis repairs. That list is a fact about the service, not a display order, so it stays hand-kept. Names and logos come from `getBrandCards()`, and a card links to our brand page only when the site shows that brand. The shared `ContactLocations` closes the page with its default padding and divider; dck passes `sectionClassName="pt-0!"` and `showDivider={false}` only because its card sits right under the hero.

## B2B form

`components/b2b-form.tsx` posts the request from the browser to the backend's `SendB2bRequest` action, through `sendB2bRequest` in `packages/shared/src/lib/site-forms-client.ts`. The backend commits an outbox message and mails the request to office@stridon.rs after the commit (umbrella ADR 0301). `lib/schemas/b2b.ts` mirrors the old site's eight fields (PIB exactly 9 digits, registration number 8) and is a factory, because every message in it is shown to the visitor in their language. The backend checks the same rules again.

stridon.rs has no newsletter (pacms-workspace#4392): brand-config's `hasNewsletter: false` hides the footer's form.

## Caching

`packages/shared/src/lib/api.ts` caches every read in Next's fetch Data Cache (`next: { revalidate: 86400, tags }` for everything stridon reads). Pages are statically prerendered and revalidate daily, so a CMS edit can take up to 24 hours to show. The tags are in place for a PACMS webhook calling `revalidateTag`, which does not exist yet. The request is wrapped in React `cache()`, so the same fetcher called from `generateMetadata` and from the page costs one read.

A build reads roughly one request per brand page plus a handful of lists. Each carries `STOREFRONT_SERVER_SECRET` on Vercel, or `PACMS_SCRIPTS_API_KEY` anywhere else (a local build, the nightly), and a build with neither fails at its first read; the root `CLAUDE.md` has the rate-limit history.
