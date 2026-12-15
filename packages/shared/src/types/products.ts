import type { components } from "./api";

/**
 * PACMS DTOs, ALIASED from the generated schema — never hand-written.
 *
 * These were transcribed by hand until 2026-08-03, and every transcription had
 * drifted from the backend: `Tag.imageUrl` was declared `string` against a
 * backend `string?` for its whole life, and `Category.ogImageUrl` was declared
 * against a field the API has never sent. A hand-written interface is a *claim*
 * about a payload rather than a derivation from one, so a wrong claim compiles
 * perfectly and hands `null` (or `undefined`) to code the types promised would
 * never see it. Aliasing makes that unrepresentable instead of detectable.
 *
 * `api.ts` is written only by the Consumer types module (umbrella ADR 0299),
 * from the description that production runs, after each pa-cms deploy that
 * changes it; this repo's `consumer-types.json` names the file. Never edit it
 * or make it by hand: `node scripts/consumer-types/refresh.mjs` in the
 * umbrella writes it again.
 *
 * Two consequences worth knowing before you fight the types:
 * - A field the backend does not mark `[Required]` generates as
 *   `field?: T | null`. Optional AND nullable is the honest shape; guard it.
 * - Generated DTOs carry fields these sites do not render. That is fine — the
 *   alternative is curating a subset by hand, which is the thing that broke.
 */

export type CategoryBreadcrumb = components["schemas"]["CategoryBreadcrumbDTO"];
export type ProductMedia = components["schemas"]["StorefrontProductMediaDTO"];

/** Lightweight DTO for product cards in lists, grids, and carousels. */
export type ProductCardData = components["schemas"]["StorefrontProductCardDTO"];

/** Full product DTO for product detail pages. */
export type Product = components["schemas"]["StorefrontProductDTO"];

/** One row of a product's spec sheet, printed by the backend; the page never formats it. */
export type SpecRow = components["schemas"]["StorefrontSpecRowDTO"];

export type ProductCardsResult = components["schemas"]["StorefrontProductsResultDTO"];

export type SitemapEntry = components["schemas"]["SitemapEntryDTO"];
