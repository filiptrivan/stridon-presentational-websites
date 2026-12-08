import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/api", () => ({
  getAllCategoriesFlat: vi.fn().mockResolvedValue([{ slug: "kutije-za-alat" }]),
  getSitemapProducts: vi.fn().mockResolvedValue([{ slug: "dck-58" }]),
  getSitemapTags: vi.fn().mockResolvedValue([{ slug: "akcija" }]),
}));
vi.stubEnv("NEXT_PUBLIC_BRAND_SLUG", "dck");

const { getSitemapProducts, getSitemapTags } = await import("../src/lib/api");
const { catalogSitemap } = await import("../src/lib/sitemap");

const urls = async (tags: boolean) =>
  (await catalogSitemap({ staticPages: ["/"], tags })).map(
    (entry) => entry.url,
  );

describe("catalogSitemap", () => {
  it("lists static pages, categories, products and, on a site with tag pages, tags", async () => {
    expect(await urls(true)).toEqual([
      "https://www.dcksrbija.rs/",
      "https://www.dcksrbija.rs/proizvodi/kategorije/kutije-za-alat",
      "https://www.dcksrbija.rs/proizvodi/dck-58",
      "https://www.dcksrbija.rs/proizvodi/tagovi/akcija",
    ]);
    vi.mocked(getSitemapTags).mockClear();
    expect(await urls(false)).toHaveLength(3);
    expect(getSitemapTags).not.toHaveBeenCalled();
  });

  // Google reads lastmod only when it is accurate, and a false one teaches it to
  // ignore the field. No source here is accurate: a render time, or a PACMS
  // row-touch stamp that a bulk save moves. So no entry carries one.
  it("gives no entry a lastModified", async () => {
    const entries = await catalogSitemap({ staticPages: ["/"], tags: true });
    expect(entries).toHaveLength(4);
    for (const entry of entries)
      expect(entry).not.toHaveProperty("lastModified");
  });

  // The sitemap is ISR: a throw keeps the last complete one, while a partial list
  // would be served for a day. So one failing source must fail the regeneration.
  it("fails rather than publish a list missing a source", async () => {
    vi.mocked(getSitemapProducts).mockRejectedValueOnce(
      new Error("API error: 524"),
    );
    await expect(urls(true)).rejects.toThrow("524");
  });
});
