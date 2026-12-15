import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import createClient from "openapi-fetch";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { storefrontCredentialHeaders } from "@brand/shared/lib/storefront-client";
import type { components, paths } from "@brand/shared/types/api";

/**
 * The backend's own `[Required]` declarations, checked against what it really sends.
 *
 * This started life checking our hand-written interfaces against real responses,
 * because `Tag.imageUrl` was declared `string` here while
 * `StorefrontTagDTO.ImageUrl` had been `string?` on the backend forever. That
 * class of bug is now gone by construction: the types are ALIASED from the
 * generated schema (`packages/shared/src/types/*.ts`), so a transcription error
 * is unrepresentable rather than merely detectable.
 *
 * What generation cannot prove is that the backend obeys its own contract. A DTO
 * marked `[Required] public string ImageUrl` whose projection LEFT JOINs and
 * sends null type-checks perfectly on both sides of the wire and still hands
 * `null` to code the schema promised would never see one. That is what this
 * still checks, and it is the only remaining shape guard worth running.
 *
 * The sibling ledger (api-contract-coverage.test.ts) protects the ROUTES; these
 * calls double as its coverage, which is why five endpoints left its debt list.
 *
 * KNOWN LIMIT: a response can only catch a violation once some row exhibits it.
 * It cannot prove a field is never null. Generation covers the declared
 * contract; this covers the delivered data; neither alone is complete.
 *
 * Scope: top-level fields. Nested shapes (ProductMedia, CategoryBreadcrumb) are
 * the obvious extension, left out to keep the first version readable.
 */

// Default is the LIVE API host. It was api.pacms.in.rs until 2026-08-30; that host is a
// retiring alias of this same backend (PACMS zone-move Phase 4B) and this fallback was one
// of only two consumers keeping it alive. This repo is outside pa-cms's CI, so nothing here
// would have failed when it goes away -- the suite would just have kept passing against a
// dead-in-waiting hostname.
const API_URL = process.env.API_URL || "https://api.prodavnicaalata.rs";
const BRAND = "dck";
const SCHEMA_FILE = resolve(__dirname, "../../../packages/shared/src/types/api.ts");

/** A stable DCK product — same one the warranty integration test registers against. */
const PRODUCT_SLUG =
  "dck-krh20v-28r2k-akumulatorska-busilica-za-beton-sds-plus-sa-2x80ah-baterije-i-punjacem-20v";

// Parsed once: the generated file is ~6,800 lines and immutable for the run.
const schemaSource = ts.createSourceFile(
  SCHEMA_FILE,
  readFileSync(SCHEMA_FILE, "utf8"),
  ts.ScriptTarget.Latest,
  true,
);

/** The type literal of a named member, or undefined — the two nested lookups below are identical. */
function memberLiteral(
  members: readonly ts.TypeElement[] | undefined,
  name: string,
): ts.TypeLiteralNode | undefined {
  const member = members?.find(
    (candidate): candidate is ts.PropertySignature =>
      ts.isPropertySignature(candidate) &&
      ts.isIdentifier(candidate.name) &&
      candidate.name.text === name,
  );
  return member?.type && ts.isTypeLiteralNode(member.type) ? member.type : undefined;
}

/**
 * Fields a generated schema marks as always present and non-null, read out of
 * the generated file itself.
 *
 * openapi-typescript emits a `[Required]` property as `name: T` and everything
 * else as `name?: T | null`, so the question token IS the backend's `[Required]`
 * attribute surviving the round trip. Reading it here rather than hand-listing
 * means a DTO change moves this check with no edit.
 */
function requiredFields(schemaName: string): string[] {
  const components = schemaSource.statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === "components",
  );

  const schema = memberLiteral(
    memberLiteral(components?.members, "schemas")?.members,
    schemaName,
  );

  // Never fall back to an empty list — that would make every assertion below
  // pass vacuously, which is worse than the drift this test exists to catch.
  if (!schema) {
    throw new Error(
      `Schema ${schemaName} not found in ${SCHEMA_FILE}. If the DTO was renamed, update this test.`,
    );
  }

  return schema.members.flatMap((member) =>
    ts.isPropertySignature(member) && !member.questionToken && ts.isIdentifier(member.name)
      ? [member.name.text]
      : [],
  );
}

// pa-cms's deploy check runs this suite on a loopback with no Cloudflare edge. There, only an
// API key passes the Storefront gate (pacms-workspace#2144). The shared credential function picks
// the credential: in CI, the Scripts' key. With no credential it throws, so the suite fails at
// once (umbrella ADR 0241). The calls go through a client typed from the same generated paths as
// the sites' own, so a route that pa-cms removes fails the type check here too (umbrella ADR 0299).
function api() {
  return createClient<paths>({
    baseUrl: API_URL,
    headers: storefrontCredentialHeaders(),
  });
}

/** The answer's data, once its status is 200. */
function answered<T>({ data, response }: { data?: T; response: Response }, label: string): T {
  expect(response.status, `${label} should answer our servers`).toBe(200);
  return data as T;
}

type Category = components["schemas"]["StorefrontCategoryDTO"];

/** Flattens the self-recursive subCategories so children are checked too. */
function flattenCategories(categories: readonly Category[]): Category[] {
  return categories.flatMap((category) => [
    category,
    ...flattenCategories(category.subCategories ?? []),
  ]);
}

function assertShape(
  schemaName: string,
  answeredItems: readonly object[],
  label: string,
) {
  // Read as plain records: the check is whether the payload holds what the schema promises.
  const items = answeredItems as readonly Record<string, unknown>[];
  expect(
    items.length,
    `${label} returned nothing — the check would pass vacuously`,
  ).toBeGreaterThan(0);

  const fields = requiredFields(schemaName);
  expect(fields.length, `${schemaName} declared no required fields`).toBeGreaterThan(0);

  // A Set, not an array: 100 items x ~15 fields would push up to 1,500 duplicate
  // strings only to dedupe them, and every row violates the same way.
  const violations = new Set<string>();
  for (const item of items) {
    for (const field of fields) {
      if (!(field in item)) violations.add(`${field}: absent from the response`);
      else if (item[field] === null) violations.add(`${field}: null`);
    }
  }

  expect(
    [...violations].sort(),
    `${schemaName} declares these [Required], but ${label} sends otherwise. Fix the BACKEND — ` +
      `either the projection that produces the null, or the attribute that over-promises. ` +
      `Do not paper over it here; the generated types trust that declaration.`,
  ).toEqual([]);
}

describe("PACMS DTO shape", () => {
  it("StorefrontCategoryDTO matches /api/Storefront/Categories", async () => {
    const categories = answered(
      await api().GET("/api/Storefront/Categories", {
        params: { query: { brandSlug: BRAND } },
      }),
      "Categories",
    );
    assertShape("StorefrontCategoryDTO", flattenCategories(categories), "Categories");
  });

  it("StorefrontTagDTO matches /api/Storefront/TagsByBrand", async () => {
    const tags = answered(
      await api().GET("/api/Storefront/TagsByBrand", {
        params: { query: { brandSlug: BRAND } },
      }),
      "TagsByBrand",
    );
    assertShape("StorefrontTagDTO", tags, "TagsByBrand");
  });

  it("StorefrontCatalogDTO matches /api/Storefront/CatalogsByBrand", async () => {
    const catalogs = answered(
      await api().GET("/api/Storefront/CatalogsByBrand", {
        params: { query: { brandSlug: BRAND } },
      }),
      "CatalogsByBrand",
    );
    assertShape("StorefrontCatalogDTO", catalogs, "CatalogsByBrand");
  });

  it("StorefrontProductCardDTO matches /api/Storefront/FilteredProducts", async () => {
    // A wide page on purpose: one card proves almost nothing about a field that
    // is null on 3% of rows, which is the shape of every bug this catches.
    const result = answered(
      await api().POST("/api/Storefront/FilteredProducts", {
        body: {
          brandSlugs: [BRAND],
          tagSlugs: [],
          attributeFilters: [],
          first: 0,
          rows: 100,
        },
      }),
      "FilteredProducts",
    );
    assertShape("StorefrontProductCardDTO", result.data, "FilteredProducts");
  });

  it("StorefrontProductDTO matches /api/Storefront/ProductBySlug", async () => {
    const product = answered(
      await api().GET("/api/Storefront/ProductBySlug", {
        params: { query: { slug: PRODUCT_SLUG } },
      }),
      "ProductBySlug",
    );
    assertShape("StorefrontProductDTO", [product], "ProductBySlug");
  });

  // The four below are not brand-scoped. They exist for stridon.rs: Stridon is
  // the parent company, not a brand in PACMS, so a brand-scoped read such as
  // `CatalogsByBrand?brandSlug=stridon` is always empty for it. They sit in this
  // suite because it is what api-contract-coverage.test.ts counts as coverage
  // for an endpoint packages/shared calls.
  it("StorefrontBrandDTO matches /api/Storefront/Brands", async () => {
    const brands = answered(await api().GET("/api/Storefront/Brands"), "Brands");
    assertShape("StorefrontBrandDTO", brands, "Brands");
  });

  it("StorefrontBrandCardDTO matches /api/Storefront/BrandCards", async () => {
    const cards = answered(await api().GET("/api/Storefront/BrandCards"), "BrandCards");
    assertShape("StorefrontBrandCardDTO", cards, "BrandCards");
  });

  it("StorefrontBrandDTO matches /api/Storefront/BrandBySlug", async () => {
    const brand = answered(
      await api().GET("/api/Storefront/BrandBySlug", {
        params: { query: { slug: "dck" } },
      }),
      "BrandBySlug",
    );
    assertShape("StorefrontBrandDTO", [brand], "BrandBySlug");
  });

  it("StorefrontCatalogDTO matches /api/Storefront/Catalogs", async () => {
    const result = answered(await api().GET("/api/Storefront/Catalogs"), "Catalogs");
    assertShape("StorefrontCatalogDTO", result.catalogs, "Catalogs");
  });
});
