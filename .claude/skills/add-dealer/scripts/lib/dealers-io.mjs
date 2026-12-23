// The two dealer lists read as plain text (one reader for the skill and the dealer-change check),
// writing one entry at a fixed anchor with the file's own line endings, the data rules, and the
// dealer-change check itself (checkDealerChange).
import { SITES } from "./common.mjs";
import { inSerbia } from "./geo.mjs";

// Same key order as every existing entry; empty fields are left out.
export const FIELD_ORDER = ["id", "name", "address", "city", "phone", "email", "website", "logoSrc", "category"];

// The DEALERS array read as plain text, without running anything. Only the shapes the files
// use are accepted (one `key: "string",` per line, the one-line coordinates, `// comments`,
// `...SPREAD,`); anything else is an error, so an unusual edit is never mistaken for a routine one.
// Returns { items, errors, text, eol }: items are entries ({ id, ..., comments }) and spreads ({ spread }).
export function parseDealers(text) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^export const DEALERS\b.*=\s*\[\s*$/.test(l));
  if (start < 0) return { items: [], errors: ["`export const DEALERS ... = [` nije nađen"], text, eol };
  const items = [];
  const errors = [];
  const bad = (i, t) => errors.push(`red ${i + 1}: neočekivan oblik „${t}“`);
  let cur = null;
  for (let i = start + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!cur) {
      if (t === "];") return { items, errors, text, eol };
      if (t === "{") cur = { comments: [] };
      else if (/^\.\.\.\w+,$/.test(t)) items.push({ spread: t.slice(3, -1) });
      else if (t && !t.startsWith("//")) bad(i, t);
      continue;
    }
    if (t === "},") {
      items.push(cur);
      cur = null;
      continue;
    }
    if (t.startsWith("//")) {
      cur.comments.push(t.replace(/^\/\/\s?/, ""));
      continue;
    }
    const field = t.match(/^(\w+): ("(?:[^"\\]|\\.)*"),$/);
    const coords = t.match(/^coordinates: \{ lat: (-?\d+(?:\.\d+)?), lng: (-?\d+(?:\.\d+)?) \},$/);
    let value;
    try {
      value = field ? JSON.parse(field[2]) : undefined; // JS-only escapes such as \' are rejected
    } catch {}
    if (field && value !== undefined && FIELD_ORDER.includes(field[1]) && !(field[1] in cur)) cur[field[1]] = value;
    else if (coords && !cur.coordinates) cur.coordinates = { lat: Number(coords[1]), lng: Number(coords[2]) };
    else bad(i, t);
  }
  errors.push("kraj niza DEALERS (`];`) nije nađen");
  return { items, errors, text, eol };
}

export const entriesOf = (parsed) => parsed.items.filter((d) => !d.spread);

function renderEntry(entry, eol) {
  const lines = ["  {"];
  for (const comment of entry.comments ?? []) lines.push(`    // ${comment}`);
  for (const key of FIELD_ORDER) {
    if (entry[key] !== undefined && entry[key] !== null && entry[key] !== "") lines.push(`    ${key}: ${JSON.stringify(entry[key])},`);
  }
  lines.push(`    coordinates: { lat: ${entry.coordinates.lat}, lng: ${entry.coordinates.lng} },`);
  lines.push("  },");
  return lines.map((l) => l + eol).join("");
}

function arrayBounds(lines) {
  const start = lines.findIndex((l) => /^export const DEALERS\b/.test(l));
  if (start < 0) throw new Error("export const DEALERS not found");
  const end = lines.findIndex((l, i) => i > start && l.trim() === "];");
  if (end < 0) throw new Error("end of the DEALERS array not found");
  return { start, end };
}

function blockOf(lines, id, start, end) {
  const idLine = lines.findIndex((l, i) => i > start && i < end && l.trim() === `id: ${JSON.stringify(id)},`);
  if (idLine < 0) throw new Error(`entry ${id} not found as text`);
  let open = idLine;
  while (open > start && lines[open] !== "  {") open--;
  const close = lines.findIndex((l, i) => i > idLine && l === "  },");
  if (open <= start || close < 0 || close > end) throw new Error(`entry ${id} is not a plain block`);
  return { open, close };
}

// Every new dealer, online or a shop, goes at the end of the list: before `...SERVICE_DEALERS`
// on dck, before the closing `];` otherwise.
export function insertEntry(text, eol, entry) {
  const lines = text.split(eol);
  const { start, end } = arrayBounds(lines);
  const spread = lines.findIndex((l, i) => i > start && i < end && /^\s*\.\.\.\w+,\s*$/.test(l));
  lines.splice(spread >= 0 ? spread : end, 0, ...renderEntry(entry, eol).slice(0, -eol.length).split(eol));
  return lines.join(eol);
}

// Rewrites one existing block in place (move mode); its comments travel in `entry.comments`.
export function replaceEntry(text, eol, entry) {
  const lines = text.split(eol);
  const { start, end } = arrayBounds(lines);
  const { open, close } = blockOf(lines, entry.id, start, end);
  lines.splice(open, close - open + 1, ...renderEntry(entry, eol).slice(0, -eol.length).split(eol));
  return lines.join(eol);
}

// Takes one existing block out (remove mode), comments inside it included.
export function removeEntry(text, eol, id) {
  const lines = text.split(eol);
  const { start, end } = arrayBounds(lines);
  const { open, close } = blockOf(lines, id, start, end);
  lines.splice(open, close - open + 1);
  return lines.join(eol);
}

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CATEGORIES = new Set(["online", "dealer", "service"]);
const PHONE_RE = /^0\d{1,2}\/\d{3,4}-\d{3,4}$/;

// Rules for a single entry. Every entry in the files must pass the first block; the entry being
// added or moved (`strict`) also the format rules below it.
export function checkEntry(d, { strict = false } = {}) {
  const errors = [];
  const warnings = [];
  if (!ID_RE.test(d.id ?? "")) errors.push(`id "${d.id}" nije kebab-case ASCII`);
  if (!d.name) errors.push(`${d.id}: nema name`);
  if (!CATEGORIES.has(d.category)) errors.push(`${d.id}: kategorija "${d.category}" ne postoji`);
  const { lat, lng } = d.coordinates ?? {};
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) errors.push(`${d.id}: koordinate nisu brojevi`);
  else if (!inSerbia(lat, lng)) errors.push(`${d.id}: koordinate ${lat}, ${lng} su van Srbije (zamenjeni lat i lng?)`);
  for (const key of FIELD_ORDER) {
    if (typeof d[key] === "string" && /[<>\n]/.test(d[key])) errors.push(`${d.id}: ${key} sadrži <, > ili novi red`);
  }
  // Service centres come from service-centers.ts, which has its own address and phone style.
  if (!strict || d.category === "service") return { errors, warnings };
  if (d.address && /\b\d{5}\b/.test(d.address)) errors.push(`${d.id}: address sadrži poštanski broj; on ne ide u adresu`);
  if (d.website && !/^https:\/\/[^/]+\/.*$/.test(d.website)) errors.push(`${d.id}: website treba da počinje sa https:// i ima / posle domena`);
  if (d.category === "dealer" && !d.address) errors.push(`${d.id}: radnja mora imati adresu`);
  if (d.phone && !PHONE_RE.test(d.phone)) warnings.push(`${d.id}: telefon "${d.phone}" nije u obliku 0XX/XXX-XXXX`);
  return { errors, warnings };
}

// Whole-site rules. `bySite` is { dck: Dealer[], "sg-tools": Dealer[] }.
function checkSites(bySite) {
  const errors = [];
  for (const [site, dealers] of Object.entries(bySite)) {
    const seen = new Set();
    for (const d of dealers) {
      // A duplicate id makes dealer-map.tsx skip the second marker without any error.
      if (seen.has(d.id)) errors.push(`${site}: id "${d.id}" se ponavlja`);
      seen.add(d.id);
      errors.push(...checkEntry(d).errors.map((e) => `${site}: ${e}`));
    }
  }
  // The same dealer must look the same on both sites; only logos differ (SG uses -neutral recolors).
  const [a, b] = Object.values(bySite);
  if (a && b) {
    const other = new Map(b.map((d) => [d.id, d]));
    for (const d of a) {
      const o = other.get(d.id);
      if (!o) continue;
      for (const key of FIELD_ORDER.filter((k) => k !== "logoSrc")) {
        if ((d[key] ?? "") !== (o[key] ?? "")) errors.push(`${d.id}: ${key} se razlikuje između sajtova ("${d[key] ?? ""}" / "${o[key] ?? ""}")`);
      }
      if (d.coordinates?.lat !== o.coordinates?.lat || d.coordinates?.lng !== o.coordinates?.lng) {
        errors.push(`${d.id}: koordinate se razlikuju između sajtova`);
      }
    }
  }
  return errors;
}

// Ids of the dck service centres (service-centers.ts): `...SERVICE_DEALERS` puts them into the
// same marker map, so a dealer may not reuse one (dealer-map.tsx keeps the first marker per id).
export const serviceIds = (text) => [...String(text ?? "").matchAll(/^\s*id:\s*"([^"]+)",\s*$/gm)].map((m) => m[1]);

// The file around the DEALERS array: the imports and code before `[`, and everything after `];`.
// The parser reads only the array, so this text must stay byte for byte as it was: a dealers.ts
// file runs at build.
function frame(parsed) {
  const lines = parsed.text.split(parsed.eol);
  const { start, end } = arrayBounds(lines);
  return { before: lines.slice(0, start + 1).join(parsed.eol), after: lines.slice(end).join(parsed.eol) };
}

// What a dealer shows on the map, one string per entry: its fields and its pin, without comments.
export const dataOf = (d) => JSON.stringify([...FIELD_ORDER, "coordinates"].map((k) => d[k] ?? null));
const PLACE_KEYS = ["address", "city", "coordinates"];
const placeOf = (d) => JSON.stringify(PLACE_KEYS.map((k) => d[k] ?? null));
const spreadsOf = (parsed) => parsed.items.filter((d) => d.spread).map((d) => d.spread).join(",");

/**
 * The dealer-change check (umbrella ADR 0376): what a person cannot check by eye. A dealer row is
 * content. An add, a move, a delete or several at once all pass when:
 * - the PR changes only the two dealer lists;
 * - each list parses, and outside its DEALERS array the file stays byte for byte the same;
 * - no id repeats, and no dealer takes a dck service centre's id;
 * - each pin is in Serbia, and each added or changed entry passes `checkEntry` with `strict`;
 * - a dealer listed on both sites is the same on both (only the logo may differ).
 * It needs no network. `pins` lists each entry with an address whose address, city or pin is new.
 * The caller checks each of them on its street with OpenStreetMap (`checkEntryPin` in osm.mjs).
 *
 * `base` and `head` map site -> parseDealers() result (or null for a missing file);
 * `changedFiles` are all files the PR changes, repo-relative with forward slashes;
 * `reservedIds` maps site -> ids already used outside the list (dck service centres).
 * Returns { kind, ok, reasons, pins } or { kind, ok, errors }. kind: none (no dealer list
 * changes) | content (only the dealer lists change) | mixed (other files too) | invalid. Only
 * `none` and `content` pass.
 */
export function checkDealerChange(base, head, changedFiles, reservedIds = {}) {
  const touched = Object.keys(SITES).filter((s) => changedFiles.includes(SITES[s]));
  if (!touched.length) return { kind: "none", ok: true, reasons: ["PR ne menja spisak dilera."], pins: [] };
  const others = changedFiles.filter((f) => !Object.values(SITES).includes(f));
  if (others.length) {
    return { kind: "mixed", ok: false, errors: [`PR sa dilerima menja samo dva spiska dilera, a menja i: ${others.join(", ")}`] };
  }

  const errors = [];
  for (const site of Object.keys(SITES)) {
    if (!head[site]) errors.push(`${site}: fajl dilera ne postoji`);
    else errors.push(...head[site].errors.map((e) => `${site}: ${e}`));
    if (touched.includes(site) && base[site]?.errors.length) errors.push(`${site} (pre izmene): ${base[site].errors.join("; ")}`);
  }
  if (errors.length) return { kind: "invalid", ok: false, errors };

  const reasons = [];
  const pins = new Map();
  for (const site of touched) {
    const [was, is] = [base[site], head[site]];
    if (!was) {
      errors.push(`${site}: fajl dilera je nov`);
      continue;
    }
    const [a, b] = [frame(was), frame(is)];
    if (a.before !== b.before || a.after !== b.after || was.eol !== is.eol) errors.push(`${site}: menja se kod ili kraj reda van niza DEALERS`);
    if (spreadsOf(was) !== spreadsOf(is)) errors.push(`${site}: menja se red „...“ u nizu DEALERS`);

    const before = new Map(entriesOf(was).map((d) => [d.id, d]));
    const after = entriesOf(is);
    const added = after.filter((d) => !before.has(d.id));
    const changed = after.filter((d) => before.has(d.id) && dataOf(before.get(d.id)) !== dataOf(d));
    const removed = [...before.keys()].filter((id) => !after.some((d) => d.id === id));
    for (const d of [...added, ...changed]) errors.push(...checkEntry(d, { strict: true }).errors.map((e) => `${site}: ${e}`));
    for (const d of [...added, ...changed.filter((d) => placeOf(before.get(d.id)) !== placeOf(d))]) {
      if (d.address) pins.set(`${d.id} ${placeOf(d)}`, d);
    }
    const list = (verb, ids) => (ids.length ? [`${site}: ${verb} ${ids.join(", ")}`] : []);
    reasons.push(...list("dodat", added.map((d) => d.id)), ...list("izmenjen", changed.map((d) => d.id)), ...list("uklonjen", removed));
  }

  const whole = checkSites(Object.fromEntries(Object.keys(SITES).map((s) => [s, entriesOf(head[s])])));
  const taken = Object.entries(reservedIds).flatMap(([s, ids]) =>
    entriesOf(head[s]).filter((x) => ids.includes(x.id)).map((x) => `${s}: id "${x.id}" već koristi ovlašćeni servis`),
  );
  errors.push(...whole, ...taken);
  if (errors.length) return { kind: "invalid", ok: false, errors: [...new Set(errors)] };
  return {
    kind: "content",
    ok: true,
    reasons: reasons.length ? reasons : ["Spisak dilera se menja samo u redosledu ili komentarima."],
    pins: [...pins.values()],
  };
}
