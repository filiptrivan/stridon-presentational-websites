import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/report-error", () => ({ reportError: vi.fn() }));

import { reportError } from "../src/lib/report-error";
import {
  sendB2bRequest,
  sendContactMessage,
  subscribeToNewsletter,
} from "../src/lib/site-forms-client";

// The browser client of the backend's anonymous form actions (umbrella ADR 0301). The fetch is
// stubbed at the wire, so each case reads the Request that would leave the browser.

const API = "https://api.test.example";
const fetchMock = vi.fn<(request: Request) => Promise<Response>>();

const B2B = {
  firstName: "Petar",
  lastName: "Petrović",
  email: "petar@example.com",
  contactPhone: "0601234567",
  companyName: "Firma DOO",
  companyAddress: "Ulica 1, Beograd",
  pib: "123456789",
  companyRegistrationNumber: "12345678",
};

const SENDS = [
  {
    action: "SubscribeToNewsletter",
    send: () => subscribeToNewsletter("dcksrbija.rs", { email: "kupac@example.com" }),
    body: { email: "kupac@example.com", site: "dcksrbija.rs" },
  },
  {
    action: "SendContactMessage",
    send: () =>
      sendContactMessage("sgtools.rs", { email: "kupac@example.com", message: "Zdravo, imam pitanje." }),
    body: { email: "kupac@example.com", message: "Zdravo, imam pitanje.", site: "sgtools.rs" },
  },
  {
    action: "SendB2bRequest",
    send: () => sendB2bRequest("stridon.rs", B2B),
    body: { ...B2B, site: "stridon.rs" },
  },
];

const CREDENTIAL_HEADERS = ["authorization", "cookie", "x-api-key", "x-internal-bypass"];

function answer(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? {} : { "content-type": "application/json" },
  });
}

function sentRequest(): Request {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  return fetchMock.mock.calls[0][0];
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.mocked(reportError).mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("NEXT_PUBLIC_API_URL", API);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each(SENDS)("$action", ({ action, send, body }) => {
  it("posts the form with its site, and with no credential", async () => {
    fetchMock.mockResolvedValue(answer(200));

    expect(await send()).toBe("sent");

    const request = sentRequest();
    expect(request.method).toBe("POST");
    expect(request.url).toBe(`${API}/api/Storefront/${action}`);
    expect(await request.json()).toEqual(body);
    expect(request.credentials).toBe("omit");
    for (const header of CREDENTIAL_HEADERS) {
      expect(request.headers.has(header)).toBe(false);
    }
  });
});

describe("an answer that is not a success", () => {
  const send = SENDS[1].send;

  it.each([
    ["INVALID_EMAIL", "invalid"],
    ["INVALID_INPUT", "invalid"],
    ["GENERIC", "unavailable"],
  ])("maps the refusal %s to %s, and reports nothing", async (errorCode, outcome) => {
    fetchMock.mockResolvedValue(
      answer(400, { statusCode: 400, errorCode, message: "Unesite ispravnu e-mail adresu." }),
    );

    expect(await send()).toBe(outcome);
    expect(reportError).not.toHaveBeenCalled();
  });

  it.each([429, 500, 503])("is failed on a %i, and reports it", async (status) => {
    fetchMock.mockResolvedValue(answer(status, { statusCode: status }));

    expect(await send()).toBe("failed");
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it("is failed when no answer comes, a CORS refusal or a dropped network, and reports it", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(await send()).toBe("failed");
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it("is failed with no request sent when NEXT_PUBLIC_API_URL is not set", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");

    expect(await send()).toBe("failed");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledTimes(1);
  });
});

// Next puts a NEXT_PUBLIC_ value in the browser bundle only where the code names it literally. A
// lookup by a computed name passes every case above, since a test's env is the real one, and is
// undefined in the browser, so every form would fail.
it("reads its address as a literal process.env.NEXT_PUBLIC_API_URL, which Next bundles", () => {
  const source = readFileSync(resolve(__dirname, "../src/lib/site-forms-client.ts"), "utf8");
  expect(source).toContain("process.env.NEXT_PUBLIC_API_URL;");
  expect(source).not.toMatch(/process\.env\[/);
});
