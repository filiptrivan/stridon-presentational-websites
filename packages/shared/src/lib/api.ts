// Caching strategy: time-based expiry only (days for structural data, hours
// for product details). No on-demand revalidation endpoint - this is a
// display-only site so slight staleness is acceptable.
//
// The cache is Next's fetch Data Cache (`next: { revalidate, tags }`), not
// `"use cache"`. Without Cache Components a `"use cache"` entry on Vercel lives
// in one instance's memory and is gone on the next deploy; a Data Cache entry
// survives it. On Vercel that cache is shared by the whole team, the webshop
// included, so it is never purged by hand.
//
// Each read calls the typed client (`storefrontApi`, storefront-client.ts), so a
// route or field that pa-cms removes fails the type check here (umbrella ADR 0299).

import { getBrandConfig } from "@brand/config";
import type { Client } from "openapi-fetch";
import { cache } from "react";
import type { paths } from "../types/api";
import type { Brand, BrandCard } from "../types/brands";
import type { Catalog, CatalogsResult } from "../types/catalogs";
import type { Category } from "../types/categories";
import type {
  Product,
  ProductCardData,
  ProductCardsResult,
  SitemapEntry,
} from "../types/products";
import type { Tag } from "../types/tags";
import { TAGS } from "./cache-tags";
import { reportError } from "./report-error";
import { type FetchTier, budgetMsFor } from "./request-budget";
import { storefrontApi } from "./storefront-client";

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

const BRAND_SLUG = getBrandConfig().brandSlug;

// One day for structural reads, one hour for product reads. A page revalidates
// as often as its freshest read. A fetch has no `expire` of its own, so how long
// a stale page may still be served is Next's default `expireTime`, one year.
const DAYS = { revalidate: 86_400 } as const;
const HOURS = { revalidate: 3_600 } as const;

type CachePolicy = { revalidate: number; tag: string };

/** The options each read adds to its request: the budget's abort and the Data Cache policy. */
type ReadInit = {
  signal: AbortSignal;
  next: { revalidate: number; tags: string[] };
};

/** What an openapi-fetch call resolves to, reduced to what `apiFetch` reads. */
type Answer<T> = { data?: T; response: Response };

/**
 * Sends one read through the typed client: `send` names the route and its
 * parameters, and spreads `init` into its options.
 *
 * Each exported read below is wrapped in React's `cache`: one network read per
 * distinct call per render. Next memoizes a GET fetch across generateMetadata
 * and the page, but only when it carries no `signal`
 * (next/dist/server/lib/dedupe-fetch.js), and every read here carries one: the
 * budget. Without it, the page's second identical read (generateMetadata, then
 * the page) waits on the first one's Data Cache entry, and a read that is never
 * cached, such as a 404, goes to the network twice. `cache` keys on argument
 * identity, so the reads take primitives only.
 */
async function apiFetch<T>(
  tier: FetchTier,
  { revalidate, tag }: CachePolicy,
  send: (api: Client<paths>, init: ReadInit) => Promise<Answer<T>>,
): Promise<T> {
  const budgetMs = budgetMsFor(tier);
  // The Sentry source names the request: its path and query, once it is made.
  let sent: string | undefined;
  const context = () => ({
    source: `apiFetch ${sent ?? "(no request made)"}`,
    details: `tier=${tier} budgetMs=${budgetMs}`,
  });

  let answer: Answer<T>;
  try {
    // storefrontApi throws, with no request sent, when API_URL or the credential
    // is missing. That error is reported below like any other.
    const api = storefrontApi();
    api.use({
      onRequest({ request }) {
        const url = new URL(request.url);
        sent = `${url.pathname}${url.search}`;
      },
    });
    answer = await send(api, {
      // A real abort, not just a lost wait: the socket is torn down, so a saturated
      // backend can shed the work instead of the request holding both a lambda and
      // a connection slot. On a miss only: Next refreshes an expired entry by
      // replaying the request without the signal (vercel/next.js#54533), in the
      // background on a dynamic route, where this code never sees the result, and
      // in the foreground when a static page is prerendered or regenerated (ISR),
      // which then waits on it unbounded. Accepted, as in pa-storefront
      // (internal-client.ts, 2026-08-10): it costs something only while the
      // backend is unhealthy.
      signal: AbortSignal.timeout(budgetMs),
      next: { revalidate, tags: [tag] },
    });
  } catch (error: unknown) {
    // A timeout or network failure produces no Response, so the `!response.ok`
    // branch below structurally cannot see it. Rethrown, never swallowed — the 404
    // guards must not receive an availability failure as a resolved absence.
    reportError(error, context());
    throw error;
  }

  const { data, response } = answer;
  if (!response.ok) {
    const error = new ApiError(
      response.status,
      `API error: ${response.status} ${response.statusText}`,
    );
    // The Data Cache stores only a 200, so a 404 is not cached here: on the
    // dynamic category and tag routes every request for a missing slug reads
    // PACMS once. Left that way, since caching a visitor-chosen slug's absence
    // would let any crawler fill the team-shared cache.
    if (response.status !== 404) {
      reportError(error, context());
    }
    throw error;
  }
  // openapi-fetch leaves `data` undefined only for an empty 200 body, which no
  // read here is described to send.
  return data as T;
}

/** The read, with a 404 as null: for the entity a route is about. */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

//#region Days profile - structural/marketing data

export const getCategories = cache(
  (): Promise<Category[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.categories }, (api, init) =>
      api.GET("/api/Storefront/Categories", {
        params: { query: { brandSlug: BRAND_SLUG } },
        ...init,
      }),
    ),
);

export const getFlatCategories = cache(
  (count = 6): Promise<Category[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.categories }, (api, init) =>
      api.GET("/api/Storefront/FlatCategories", {
        params: { query: { brandSlug: BRAND_SLUG, count } },
        ...init,
      }),
    ),
);

export async function getAllCategoriesFlat(): Promise<Category[]> {
  const { flattenAllCategories } = await import("./categories");
  return flattenAllCategories(await getCategories());
}

export const getCatalogs = cache(
  (): Promise<Catalog[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.catalogs }, (api, init) =>
      api.GET("/api/Storefront/CatalogsByBrand", {
        params: { query: { brandSlug: BRAND_SLUG } },
        ...init,
      }),
    ),
);

// Not brand-scoped: every catalog in the CMS, each carrying the manufacturers it
// belongs to. `getCatalogs()` above filters by BRAND_SLUG, which only resolves for
// an app whose slug is itself a brand in PACMS (dck, sg-tools). Stridon is the parent
// company, not a brand there, so for it that call is structurally always empty and
// this is the endpoint that has the data.
export const getAllCatalogs = cache(
  (): Promise<CatalogsResult> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.catalogs }, (api, init) =>
      api.GET("/api/Storefront/Catalogs", init),
    ),
);

// The three brand fetchers below are not brand-scoped either - the CMS brand list is
// the webshop's full catalogue of manufacturers, ordered by `orderNumber`, then id.

// Full fidelity, and heavy: 234 rows carrying their whole htmlDescription, ~848 KB.
// It is the only brand list that carries `orderNumber`, which is how stridon picks
// and orders the brands it shows; a page that only needs names and logos can read
// `getBrandCards()` instead. The Data Cache skips an entry over 2 MB (only a
// warning in the server log), and an entry is the body base64-encoded, so the
// raw ceiling is about 1.5 MB: ~848 KB makes an entry of ~1.13 MB.
export const getBrands = cache(
  (count?: number): Promise<Brand[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.brands }, (api, init) =>
      api.GET("/api/Storefront/Brands", {
        params: { query: { count } },
        ...init,
      }),
    ),
);

export const getBrandCards = cache(
  (count?: number): Promise<BrandCard[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.brands }, (api, init) =>
      api.GET("/api/Storefront/BrandCards", {
        params: { query: { count } },
        ...init,
      }),
    ),
);

export const getBrandBySlug = cache(
  (slug: string): Promise<Brand | null> =>
    orNull(
      apiFetch("critical", { ...DAYS, tag: TAGS.brands }, (api, init) =>
        api.GET("/api/Storefront/BrandBySlug", {
          params: { query: { slug } },
          ...init,
        }),
      ),
    ),
);

export const getSitemapProducts = cache(
  (): Promise<SitemapEntry[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.products }, (api, init) =>
      api.GET("/api/Storefront/SitemapProductsByBrand", {
        params: { query: { brandSlug: BRAND_SLUG } },
        ...init,
      }),
    ),
);

export const getTagsByBrand = cache(
  (count?: number): Promise<Tag[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.tags }, (api, init) =>
      api.GET("/api/Storefront/TagsByBrand", {
        params: { query: { brandSlug: BRAND_SLUG, count } },
        ...init,
      }),
    ),
);

// Backend endpoints below are not brand-scoped — they return tags across all brands.
// Tag detail pages filter products by BRAND_SLUG, so cross-brand tags render empty grids.

export const getSitemapTags = cache(
  (): Promise<SitemapEntry[]> =>
    apiFetch("auxiliary", { ...DAYS, tag: TAGS.tags }, (api, init) =>
      api.GET("/api/Storefront/SitemapTags", init),
    ),
);

//#endregion

//#region Hours profile - product/detail data

export const getProductBySlug = cache(
  (slug: string): Promise<Product | null> =>
    orNull(
      apiFetch("critical", { ...HOURS, tag: TAGS.products }, (api, init) =>
        api.GET("/api/Storefront/ProductBySlug", {
          params: { query: { slug } },
          ...init,
        }),
      ),
    ),
);

export const getCategoryBySlug = cache(
  (slug: string): Promise<Category | null> =>
    orNull(
      apiFetch("critical", { ...HOURS, tag: TAGS.categories }, (api, init) =>
        api.GET("/api/Storefront/CategoryBySlug", {
          params: { query: { slug, brandSlug: BRAND_SLUG } },
          ...init,
        }),
      ),
    ),
);

// The three FilteredProducts fetchers below differ only in how they narrow the
// query, so this shares the request shape. `tagSlugs: []` sits before the spread
// so a tag filter overrides it. Each takes the tier from its caller: the same
// query is a listing route's grid (critical) and a product page's
// similar-products strip (auxiliary). The narrowing is a primitive argument of
// each cached read, never an object, since `cache` keys on argument identity.
function fetchFilteredProducts(
  narrow: { categorySlug?: string; tagSlugs?: string[] },
  offset: number,
  limit: number,
  tier: FetchTier,
): Promise<ProductCardsResult> {
  return apiFetch(tier, { ...HOURS, tag: TAGS.products }, (api, init) =>
    api.POST("/api/Storefront/FilteredProducts", {
      body: {
        brandSlugs: [BRAND_SLUG],
        tagSlugs: [],
        // Required by the description; these sites filter by no attribute.
        attributeFilters: [],
        ...narrow,
        first: offset,
        rows: limit,
      },
      ...init,
    }),
  );
}

export const getFilteredProducts = cache(
  (offset: number, limit: number, tier: FetchTier): Promise<ProductCardsResult> =>
    fetchFilteredProducts({}, offset, limit, tier),
);

export const getTopProductsByBrand = cache(
  (count = 4): Promise<ProductCardData[]> =>
    apiFetch("auxiliary", { ...HOURS, tag: TAGS.products }, (api, init) =>
      api.GET("/api/Storefront/TopProductsByBrand", {
        params: { query: { brandSlug: BRAND_SLUG, count } },
        ...init,
      }),
    ),
);

export const getFilteredProductsByCategory = cache(
  (
    categorySlug: string,
    offset: number,
    limit: number,
    tier: FetchTier,
  ): Promise<ProductCardsResult> =>
    fetchFilteredProducts({ categorySlug }, offset, limit, tier),
);

export const getTagBySlug = cache(
  (slug: string): Promise<Tag | null> =>
    orNull(
      apiFetch("critical", { ...HOURS, tag: TAGS.tags }, (api, init) =>
        api.GET("/api/Storefront/TagBySlug", {
          params: { query: { slug } },
          ...init,
        }),
      ),
    ),
);

export const getFilteredProductsByTag = cache(
  (
    tagSlug: string,
    offset: number,
    limit: number,
    tier: FetchTier,
  ): Promise<ProductCardsResult> =>
    fetchFilteredProducts({ tagSlugs: [tagSlug] }, offset, limit, tier),
);

//#endregion
