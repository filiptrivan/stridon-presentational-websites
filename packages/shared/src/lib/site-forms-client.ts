// The one place these sites call the backend's form actions: the newsletter signup, the contact
// message and stridon's B2B request (umbrella ADR 0301, decisions 4 and 5). The browser calls them
// straight from the visitor's page. The backend checks the input, commits an outbox message and
// answers at once, and Brevo gets the message after the commit, so the visitor never waits on it.
//
// It sends no credential and no cookie. The actions are anonymous and browser-callable with the
// Strict limit for each visitor, and the backend lets a brand origin call them only without
// credentials (pa-cms `CorsAllowListExtensions`). So this client never imports
// `storefront-client.ts`, whose server credential must never reach a browser bundle.
//
// The address is NEXT_PUBLIC_API_URL: production's API in each app's committed `.env.production`,
// and the staging API in a Vercel Preview, which sets its own value.
//
// A refusal is a 400 whose `errorCode` is INVALID_EMAIL, INVALID_INPUT or GENERIC (pa-cms
// `SiteFormErrorCodes`). Its `message` is the backend's text in the "Vi" form, so a form shows
// its own text for each outcome, in its brand's voice, and never the backend's message.

import createClient from "openapi-fetch";

import { reportError } from "./report-error";
import type { components, paths } from "../types/api";

type Schemas = components["schemas"];
export type NewsletterSignup = Omit<Schemas["NewsletterSignupDTO"], "site">;
export type ContactMessage = Omit<Schemas["ContactMessageDTO"], "site">;
export type B2bRequest = Omit<Schemas["B2bRequestDTO"], "site">;

/**
 * What a form shows after a send:
 * - `sent`: the backend took the form;
 * - `invalid`: the backend refused the input (INVALID_EMAIL or INVALID_INPUT);
 * - `unavailable`: the site cannot take this form now (GENERIC: a site with no newsletter list);
 * - `failed`: no answer, or one this client does not know (a 429, a 5xx, a network error).
 */
export type SiteFormOutcome = "sent" | "invalid" | "unavailable" | "failed";

/**
 * The time a visitor waits for the backend's answer. The action only commits one row, so a
 * healthy answer takes well under a second; the rest is a slow phone network. A timeout after
 * the commit makes a second mail if the visitor sends again: one extra mail in the site's own
 * inbox, which is accepted.
 */
export const SITE_FORM_BUDGET_MS = 10_000;

const API_URL_ENV = "NEXT_PUBLIC_API_URL";

/** Signs `email` up for the newsletter of `site` ("dcksrbija.rs"). A repeat signup is `sent` too. */
export function subscribeToNewsletter(site: string, signup: NewsletterSignup) {
  return post("/api/Storefront/SubscribeToNewsletter", { ...signup, site });
}

/** Sends a visitor's message to the inbox of `site`. */
export function sendContactMessage(site: string, contact: ContactMessage) {
  return post("/api/Storefront/SendContactMessage", { ...contact, site });
}

/** Sends a company's request for B2B access to the inbox of `site`. */
export function sendB2bRequest(site: string, request: B2bRequest) {
  return post("/api/Storefront/SendB2bRequest", { ...request, site });
}

type FormPath =
  | "/api/Storefront/SubscribeToNewsletter"
  | "/api/Storefront/SendContactMessage"
  | "/api/Storefront/SendB2bRequest";

type FormBody<P extends FormPath> = NonNullable<
  paths[P]["post"]["requestBody"]
>["content"]["application/json"];

async function post<P extends FormPath>(path: P, body: FormBody<P>): Promise<SiteFormOutcome> {
  const baseUrl = process.env[API_URL_ENV];
  if (!baseUrl) {
    reportError(new Error(`${API_URL_ENV} is not set`), { source: path });
    return "failed";
  }

  // Made at each call, so a test's stub of `fetch` and of the env is the one in place.
  const client = createClient<paths>({ baseUrl, credentials: "omit" });

  try {
    // openapi-fetch's generic call cannot narrow a union of paths, so the body is cast to the
    // body of one of them; `FormBody<P>` has already checked it at each caller above.
    const { response, error } = await client.POST(path as "/api/Storefront/SendContactMessage", {
      body: body as FormBody<"/api/Storefront/SendContactMessage">,
      signal: AbortSignal.timeout(SITE_FORM_BUDGET_MS),
    });
    if (response.ok) return "sent";

    const code = (error as Schemas["ApiErrorDTO"] | undefined)?.errorCode;
    if (response.status === 400 && (code === "INVALID_EMAIL" || code === "INVALID_INPUT")) {
      return "invalid";
    }
    if (response.status === 400 && code === "GENERIC") return "unavailable";

    reportError(new Error(`Site form answered ${response.status}`), {
      source: path,
      details: code ?? undefined,
    });
    return "failed";
  } catch (thrown) {
    // A network error, a CORS refusal or the timeout: the browser gives no answer to read.
    reportError(thrown, { source: path });
    return "failed";
  }
}
