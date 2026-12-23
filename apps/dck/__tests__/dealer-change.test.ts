import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { DEALERS as DCK_DEALERS } from "@/constants/dealers";

import { DEALERS as SG_DEALERS } from "../../sg-tools/constants/dealers";
import {
  checkDealerChange,
  entriesOf,
  parseDealers,
} from "../../../.claude/skills/add-dealer/scripts/lib/dealers-io.mjs";
import { addressInputOf } from "../../../.claude/skills/add-dealer/scripts/lib/osm.mjs";

/**
 * `checkDealerChange` is the dealer-change check (.github/workflows/dealer-change.yml). A dealer
 * row is content (umbrella ADR 0376): any valid change to the two lists passes, and the Merge
 * queue lands the PR. It fails a list that a person cannot check by eye. Such a list does not
 * parse, has code outside the array, repeats an id, or takes a service centre's id. Or it has a
 * pin outside Serbia, or it shows a shared dealer differently on the two sites. The street test
 * of each pin needs OpenStreetMap, so this file tests only which entries go to it (`pins`).
 *
 * The lists below are written out by hand rather than with the skill's writer, so a change to the
 * writer cannot make its own output look valid.
 */

const DCK = "apps/dck/constants/dealers.ts";
const SG = "apps/sg-tools/constants/dealers.ts";

interface Entry {
  id: string;
  category?: "dealer" | "online" | "service";
  address?: string;
  phone?: string;
  lat?: number;
}

const block = ({
  id,
  category = "dealer",
  address = "Glavna 1",
  phone,
  lat = 44.8,
}: Entry) =>
  [
    "  {",
    `    id: "${id}",`,
    `    name: "${id}",`,
    `    address: "${address}",`,
    `    city: "Beograd",`,
    ...(phone ? [`    phone: "${phone}",`] : []),
    `    category: "${category}",`,
    `    coordinates: { lat: ${lat}, lng: 20.4 },`,
    "  },",
  ].join("\n");

const BASE: Entry[] = [
  { id: "web-1", category: "online" },
  { id: "web-2", category: "online" },
  ...[1, 2, 3, 4, 5].map((n) => ({ id: `shop-${n}`, lat: 44.8 + n / 100 })),
];

const fileText = (entries: Entry[], spread?: string, after = "") =>
  [
    'import type { Dealer } from "@brand/shared/types/dealers";',
    "",
    "export const DEALERS: Dealer[] = [",
    ...entries.map(block),
    ...(spread ? [`  ...${spread},`] : []),
    "];",
    after,
  ].join("\n");

// dck spreads its service centres at the end of the list; sg-tools has none.
const dck = (entries: Entry[], after?: string) =>
  parseDealers(fileText(entries, "SERVICE_DEALERS", after));
const sg = (entries: Entry[], after?: string) =>
  parseDealers(fileText(entries, undefined, after));
const both = (entries: Entry[], after?: string) => ({
  dck: dck(entries, after),
  "sg-tools": sg(entries, after),
});
const moved = (id: string, change: Partial<Entry>) =>
  BASE.map((entry) => (entry.id === id ? { ...entry, ...change } : entry));

const NEW: Entry = { id: "new-shop", address: "Nova 7", lat: 44.9 };
const NEW_ONLINE: Entry = { id: "new-web", category: "online", lat: 44.9 };
const CODE = 'console.log("runs at build time");';

const base = both(BASE);

describe("checkDealerChange", () => {
  it.each([
    {
      name: "an add on one site",
      head: { dck: dck([...BASE, NEW]) },
      files: [DCK],
      kind: "content",
    },
    {
      name: "two dealers added at once on both sites",
      head: both([...BASE, NEW, NEW_ONLINE]),
      files: [DCK, SG],
      kind: "content",
    },
    {
      name: "a move on both sites",
      head: both(moved("shop-5", { address: "Nova 9", lat: 44.9 })),
      files: [DCK, SG],
      kind: "content",
    },
    {
      name: "a move of one of the first 6",
      head: both(moved("shop-1", { address: "Nova 9" })),
      files: [DCK, SG],
      kind: "content",
    },
    {
      name: "a delete from both sites",
      head: both(BASE.slice(0, -1)),
      files: [DCK, SG],
      kind: "content",
    },
    {
      name: "a delete, a move and an add at once",
      head: both([
        ...moved("shop-5", { address: "Nova 9" }).filter(
          (e) => e.id !== "shop-4",
        ),
        NEW,
      ]),
      files: [DCK, SG],
      kind: "content",
    },
    {
      name: "any other file changed",
      head: {},
      files: ["package.json"],
      kind: "none",
    },
    {
      name: "an add plus another file",
      head: { dck: dck([...BASE, NEW]) },
      files: [DCK, "apps/dck/app/page.tsx"],
      kind: "mixed",
    },
    {
      name: "an add plus code outside the list",
      head: { dck: dck([...BASE, NEW], CODE) },
      files: [DCK],
      kind: "invalid",
    },
    {
      name: "a spread line taken out",
      head: { dck: parseDealers(fileText([...BASE, NEW])) },
      files: [DCK],
      kind: "invalid",
    },
    {
      name: "line endings changed",
      head: {
        dck: parseDealers(
          fileText(BASE, "SERVICE_DEALERS").replace(/\n/g, "\r\n"),
        ),
      },
      files: [DCK],
      kind: "invalid",
    },
    {
      name: "a duplicate id",
      head: { dck: dck([...BASE, { ...NEW, id: "shop-2" }]) },
      files: [DCK],
      kind: "invalid",
    },
    {
      name: "a new dealer with a service centre's id",
      head: { dck: dck([...BASE, { ...NEW, id: "service-1" }]) },
      files: [DCK],
      reserved: { dck: ["service-1"] },
      kind: "invalid",
    },
    {
      name: "a pin outside Serbia",
      head: { dck: dck([...BASE, { ...NEW, lat: 20.4 }]) },
      files: [DCK],
      kind: "invalid",
    },
    {
      name: "an add on both sites with different data",
      head: {
        dck: dck([...BASE, NEW]),
        "sg-tools": sg([...BASE, { ...NEW, phone: "011/999-9999" }]),
      },
      files: [DCK, SG],
      kind: "invalid",
    },
    {
      name: "a move on one site of a dealer on both",
      head: { dck: dck(moved("shop-5", { address: "Nova 9" })) },
      files: [DCK],
      kind: "invalid",
    },
    {
      name: "a new shop with a postal code in its address",
      head: { dck: dck([...BASE, { ...NEW, address: "Nova 7, 11000" }]) },
      files: [DCK],
      kind: "invalid",
    },
  ])("$name: $kind", ({ head, files, reserved, kind }) => {
    const result = checkDealerChange(
      base,
      { ...base, ...head },
      files,
      reserved,
    );
    expect(result.kind, JSON.stringify(result.reasons ?? result.errors)).toBe(
      kind,
    );
    expect(result.ok).toBe(kind === "content" || kind === "none");
  });
});

describe("checkDealerChange pins", () => {
  const pinsOf = (head: Partial<typeof base>, files: string[]) =>
    checkDealerChange(base, { ...base, ...head }, files).pins?.map(
      (d: { id: string }) => d.id,
    );

  it("sends each new or moved shop to the street test once, even when it is on both sites", () => {
    expect(
      pinsOf(both([...moved("shop-5", { address: "Nova 9" }), NEW]), [DCK, SG]),
    ).toEqual(["new-shop", "shop-5"]);
  });

  it("sends no shop whose address and pin stay, and no deleted shop", () => {
    expect(
      pinsOf(both(moved("shop-5", { phone: "011/999-9999" })), [DCK, SG]),
    ).toEqual([]);
    expect(pinsOf(both(BASE.slice(0, -1)), [DCK, SG])).toEqual([]);
  });
});

describe("addressInputOf", () => {
  it.each([
    {
      address: "Mitra Trifunovića-Uče 27",
      street: "Mitra Trifunovića-Uče",
      numberRaw: "27",
    },
    {
      address: "Bulevar oslobođenja 30a",
      street: "Bulevar oslobođenja",
      numberRaw: "30a",
    },
    {
      address: "Put za Novi Sad bb",
      street: "Put za Novi Sad",
      numberRaw: "bb",
    },
    { address: "Glavna", street: "Glavna", numberRaw: "" },
  ])("$address", ({ address, street, numberRaw }) => {
    expect(addressInputOf({ address, city: "Beograd" })).toMatchObject({
      street,
      numberRaw,
      place: "Beograd",
    });
  });
});

/**
 * The skill and the check read the dealer files as text, never by importing them, so this keeps
 * the parser honest against what the sites actually import.
 */
describe("dealer lists", () => {
  const REPO_ROOT = resolve(__dirname, "../../..");
  const withoutComments = (entry: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(entry).filter(([key]) => key !== "comments"),
    );

  it.each([
    { site: "dck", file: DCK, imported: DCK_DEALERS },
    { site: "sg-tools", file: SG, imported: SG_DEALERS },
  ])("$site: the parser reads what the site imports", ({ file, imported }) => {
    const parsed = parseDealers(readFileSync(resolve(REPO_ROOT, file), "utf8"));
    expect(parsed.errors).toEqual([]);
    expect(entriesOf(parsed).map(withoutComments)).toEqual(
      imported.filter((dealer) => dealer.category !== "service"),
    );
  });
});
