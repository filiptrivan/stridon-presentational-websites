#!/usr/bin/env node
// The dealer-change check (.github/workflows/dealer-change.yml): checks a PR with
// checkDealerChange(), then each new address or pin on its street with OpenStreetMap
// (checkEntryPin). It runs from the base commit and reads the PR's dealer files as text with
// `git show`, so nothing from the PR is executed.
//
//   classify-pr.mjs --base <sha> --head <sha>     exit 0 pass, 1 fail
import fs from "node:fs";
import { readOptions, print, fail, run, SITES, SERVICE_FILES } from "./lib/common.mjs";
import { checkDealerChange, parseDealers, serviceIds } from "./lib/dealers-io.mjs";
import { checkEntryPin } from "./lib/osm.mjs";

const { base, head } = readOptions(process.argv.slice(2), ["base", "head"]);
// Full commit ids from the pull_request event, so a value can never act as a git option.
for (const sha of [base, head]) if (!/^[0-9a-f]{40}$/.test(sha ?? "")) fail(`--base i --head moraju biti pun SHA commita, a ne „${sha ?? ""}“.`);

const mergeBase = run("git", ["merge-base", base, head]).stdout.trim();
if (!mergeBase) fail(`Nema zajedničkog pretka za ${base} i ${head}.`);
const names = run("git", ["diff", "--name-only", "--no-renames", mergeBase, head]);
if (names.status !== 0) fail(`git diff nije uspeo: ${names.stderr}`);
const changed = names.stdout.split(/\r?\n/).filter(Boolean);

const at = (ref, file) => {
  const r = run("git", ["show", `${ref}:${file}`]);
  return r.status === 0 ? parseDealers(r.stdout) : null;
};
const lists = (ref) => Object.fromEntries(Object.entries(SITES).map(([site, file]) => [site, at(ref, file)]));
const reserved = Object.fromEntries(Object.entries(SERVICE_FILES).map(([site, file]) => [site, serviceIds(run("git", ["show", `${head}:${file}`]).stdout)]));

let gate;
try {
  gate = checkDealerChange(lists(mergeBase), lists(head), changed, reserved);
  // One entry at a time, within Nominatim's usage policy (osm.mjs keeps one request a second).
  const off = [];
  for (const entry of gate.ok ? gate.pins : []) {
    const pin = await checkEntryPin(entry);
    if (!pin.ok) off.push(...pin.reasons.map((r) => `${entry.id}: ${r}`));
    else gate.reasons.push(`${entry.id}: ${pin.how}`);
  }
  if (off.length) gate = { kind: "invalid", ok: false, errors: off };
} catch (err) {
  // A network error included: a re-run of the job tries again.
  gate = { kind: "invalid", ok: false, errors: [`provera nije uspela: ${err.message}`] };
}
print({ ...gate, pins: gate.pins?.map((d) => d.id) });

const lines = gate.reasons ?? gate.errors ?? [];
const title = { none: "Nije izmena dilera", content: "Izmena dilera prolazi proveru", mixed: "Izmena dilera uz druge fajlove", invalid: "Spisak dilera ne prolazi proveru" }[gate.kind];
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### dealer-change: ${title}\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`);
process.exit(gate.ok ? 0 : 1);
