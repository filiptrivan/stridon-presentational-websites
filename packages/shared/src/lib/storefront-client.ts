// The one place a server of these sites makes a Storefront API client (umbrella ADR 0241, ADR
// 0299). Each call goes through `storefrontApi()`, an `openapi-fetch` client typed from the
// generated `paths` (`../types/api`), as in pa-storefront. So a route or a field that pa-cms
// removes fails the type check at the call that uses it. The Consumer types module writes those
// types from the description that production runs (`consumer-types.json` at the repo's root).
// The lint rule `packages/shared/eslint/storefront-address.mjs` refuses a Storefront API address
// in any other file, except a test.
//
// The Storefront gate in pa-cms serves an action that is not Browser-callable only to "our
// server". That is a call with the Cloudflare edge marker, or a call with an API key.
// - STOREFRONT_SERVER_SECRET goes as X-Internal-Bypass. Only a deployed storefront holds it,
//   and Cloudflare turns it into the edge marker, so it means nothing on loopback or a local
//   backend.
// - PACMS_SCRIPTS_API_KEY goes as X-Api-Key. Every caller that is not a deployed storefront
//   holds it: a local build, the nightly, a test suite. It passes on every host.
// Each credential present is sent. With neither, the call throws before it leaves, so a caller
// with no credential fails at once and never waits for the gate's refusal.
//
// Env is read at each call, never at module load: a test stubs it per case, and a build and a
// serve run the same bundle.
//
// Kept free of React and @brand/config, so a dck route handler or server action can import it
// without a brand slug at module load.

import createClient, { type Client } from "openapi-fetch";

import type { paths } from "../types/api";

const STOREFRONT_SERVER_SECRET_ENV = "STOREFRONT_SERVER_SECRET";
const SCRIPTS_API_KEY_ENV = "PACMS_SCRIPTS_API_KEY";

export class MissingStorefrontCredentialError extends Error {
  constructor() {
    super(
      `A Storefront API call needs a credential: set ${STOREFRONT_SERVER_SECRET_ENV} ` +
        `(a deployed storefront) or ${SCRIPTS_API_KEY_ENV} (every other caller: a local ` +
        `build, a script, a test suite).`,
    );
    this.name = "MissingStorefrontCredentialError";
    Object.setPrototypeOf(this, MissingStorefrontCredentialError.prototype);
  }
}

export type StorefrontCredentialOptions = {
  /**
   * An API key that replaces the Scripts' key as X-Api-Key, for an action that authorizes the
   * key itself beyond the gate. Only the warranty registration does (its `[AuthGuard]`).
   */
  apiKey?: string;
};

/**
 * The credential headers of a Storefront API call. Throws when there is no credential.
 */
export function storefrontCredentialHeaders(
  options: StorefrontCredentialOptions = {},
): Record<string, string> {
  const secret = process.env[STOREFRONT_SERVER_SECRET_ENV];
  const apiKey = options.apiKey || process.env[SCRIPTS_API_KEY_ENV];

  const headers: Record<string, string> = {};
  if (secret) headers["X-Internal-Bypass"] = secret;
  if (apiKey) headers["X-Api-Key"] = apiKey;
  if (Object.keys(headers).length === 0) {
    throw new MissingStorefrontCredentialError();
  }
  return headers;
}

/**
 * A client of the Storefront API, with the credential on each request it sends. Throws, with no
 * request sent, when API_URL or the credential is missing.
 *
 * Made at each call, which costs nothing: so env is read at each call, and the client takes the
 * global `fetch` that is in place then (Next's patched fetch, or a test's stub). Next reads a
 * `next: { revalidate, tags }` option from the Request that openapi-fetch sends, so a read
 * keeps its Data Cache policy.
 */
export function storefrontApi(
  options: StorefrontCredentialOptions = {},
): Client<paths> {
  const apiUrl = process.env.API_URL;
  if (!apiUrl) throw new Error("API_URL is required");

  return createClient<paths>({
    baseUrl: apiUrl,
    headers: storefrontCredentialHeaders(options),
  });
}

/** dck's product search: the product autocomplete, uncached, bounded by `signal`. */
export async function fetchProductsAutocompleteByBrand(
  q: string,
  brandSlug: string,
  signal: AbortSignal,
) {
  return storefrontApi().GET("/api/Storefront/ProductsAutocompleteByBrand", {
    params: { query: { q, brandSlug } },
    cache: "no-store",
    signal,
  });
}

/**
 * The fields of a warranty registration form, as the description names them. The warranty
 * integration suite casts its FormData to it as this file does.
 */
export type WarrantyRegistrationForm = NonNullable<
  paths["/api/Storefront/SubmitWarrantyRegistration"]["post"]["requestBody"]
>["content"]["multipart/form-data"];

/**
 * dck's warranty registration, with DCK's own key (`PACMS_API_KEY`). The action has
 * `[AuthGuard]`, which needs an authenticated API key beyond the gate. The edge marker
 * authenticates nobody, and DCK's key will get the action's permission (PA Board 7699169).
 * No timeout: see the end of request-budget.ts.
 *
 * The route and the answer are typed; the form is not. It is FormData, since it carries the
 * receipt file, and openapi-fetch sends FormData as it is. So the form's fields are outside the
 * type check. The action's tests and the integration suite check them.
 */
export async function postWarrantyRegistration(body: FormData, apiKey: string) {
  return storefrontApi({ apiKey }).POST(
    "/api/Storefront/SubmitWarrantyRegistration",
    { body: body as unknown as WarrantyRegistrationForm },
  );
}
