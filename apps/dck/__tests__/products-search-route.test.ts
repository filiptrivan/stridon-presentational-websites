import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@brand/shared/lib/report-error", () => ({ reportError: vi.fn() }));

import { reportError } from "@brand/shared/lib/report-error";
import { GET } from "../app/api/products/search/route";

const mockFetch = vi.fn();

const search = (q: string) =>
  GET(new Request(`http://dck.test/api/products/search?q=${encodeURIComponent(q)}`));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mockFetch);
  vi.stubEnv("API_URL", "http://api.test");
  vi.stubEnv("PACMS_SCRIPTS_API_KEY", "scripts-key");
  vi.stubEnv("STOREFRONT_SERVER_SECRET", "");
});

describe("GET /api/products/search", () => {
  it("asks PACMS for dck's products, uncached, and answers its hits", async () => {
    mockFetch.mockResolvedValue(
      Response.json([
        { slug: "busilica", title: "Bušilica", sku: "KRH20V", imageUrl: null },
      ]),
    );

    const response = await search("buši");

    const request = mockFetch.mock.calls[0][0] as Request;
    const url = new URL(request.url);
    expect(url.pathname).toBe("/api/Storefront/ProductsAutocompleteByBrand");
    expect(url.searchParams.get("q")).toBe("buši");
    expect(url.searchParams.get("brandSlug")).toBe("dck");
    expect(request.cache).toBe("no-store");
    expect(await response.json()).toEqual({
      hits: [{ slug: "busilica", title: "Bušilica", sku: "KRH20V", imageUrl: null }],
    });
  });

  // The description marks each field of a hit optional. A hit with no slug or title
  // cannot be picked or named in the form.
  it("drops a hit with no slug or no title, and fills a missing sku and image with null", async () => {
    mockFetch.mockResolvedValue(
      Response.json([
        { slug: null, title: "Bez slug-a" },
        { slug: "bez-naslova", title: "" },
        { slug: "busilica", title: "Bušilica" },
      ]),
    );

    const response = await search("b");

    expect(await response.json()).toEqual({
      hits: [{ slug: "busilica", title: "Bušilica", sku: null, imageUrl: null }],
    });
  });

  it("answers 502 and reports when PACMS fails, rather than no hits", async () => {
    mockFetch.mockResolvedValue(new Response("", { status: 429 }));

    const response = await search("b");

    expect(response.status).toBe(502);
    expect(reportError).toHaveBeenCalledOnce();
  });

  it("answers 500 and reports when the request cannot be made", async () => {
    vi.stubEnv("PACMS_SCRIPTS_API_KEY", "");

    const response = await search("b");

    expect(response.status).toBe(500);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledOnce();
  });
});
