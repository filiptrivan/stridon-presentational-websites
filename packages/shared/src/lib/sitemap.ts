import { getBrandConfig } from "@brand/config";
import type { MetadataRoute } from "next";

import {
  getAllCategoriesFlat,
  getSitemapProducts,
  getSitemapTags,
} from "./api";

/**
 * The dck and sg-tools sitemap: the static pages, every category and product,
 * and every tag on a site that has tag pages.
 *
 * No entry carries a lastModified. Google reads lastmod only when it is
 * "consistently and verifiably accurate" (Search Central, "Build and submit a
 * sitemap", read 2026-12-07). A false date teaches it to ignore the field.
 * The render time is the same on every entry. SitemapProductsByBrand and
 * SitemapTags carry only PACMS ModifiedAt, a row-touch stamp that a bulk save
 * moves (pa-cms#1106). They do not carry LastCrawlerVisibleChangeAt, the date
 * that prodavnicaalata.rs gives its products.
 */
export async function catalogSitemap({
  staticPages,
  tags,
}: {
  staticPages: readonly string[];
  tags: boolean;
}): Promise<MetadataRoute.Sitemap> {
  const { siteUrl } = getBrandConfig();

  // All or nothing. This route is ISR, revalidated daily, so a list that lost a
  // source to a backend blip would be served until the next day; a throw keeps
  // the last complete sitemap and the regeneration is retried. At build a throw
  // fails the build, like any prerender that cannot read PACMS.
  const [categories, products, tagEntries] = await Promise.all([
    getAllCategoriesFlat(),
    getSitemapProducts(),
    tags ? getSitemapTags() : [],
  ]);

  return [
    ...staticPages.map((path) => ({ url: `${siteUrl}${path}` })),
    ...categories.map(({ slug }) => ({
      url: `${siteUrl}/proizvodi/kategorije/${slug}`,
    })),
    ...products.map(({ slug }) => ({ url: `${siteUrl}/proizvodi/${slug}` })),
    ...tagEntries.map(({ slug }) => ({
      url: `${siteUrl}/proizvodi/tagovi/${slug}`,
    })),
  ];
}
