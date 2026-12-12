import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * A route that pa-cms removes from its description fails the type check at the call that uses
 * it (umbrella ADR 0299). The sites call the Storefront API only through `openapi-fetch` clients
 * typed from the generated `paths`, so the Consumer type check of a pa-cms change (`pnpm
 * typecheck`, named in `consumer-types.json`) names the file and line of each caller.
 *
 * This test type-checks the shared API library twice: with the generated types as they are, and
 * with one route taken out. It proves that the typed client turns a removed route into a type
 * error at its call. It guards only the one route it removes; the lane of each consumer refuses
 * a hand-made request.
 */

const REPO_ROOT = resolve(__dirname, "../../..");
const TYPES_FILE = resolve(REPO_ROOT, "packages/shared/src/types/api.ts");
const API_FILE = resolve(REPO_ROOT, "packages/shared/src/lib/api.ts");
const REMOVED_ROUTE = "/api/Storefront/Brands";

const typesText = readFileSync(TYPES_FILE, "utf8");

/** The generated types with `route` taken out of `paths`, as when pa-cms removes it. */
function withoutRoute(route: string): string {
  const source = ts.createSourceFile(TYPES_FILE, typesText, ts.ScriptTarget.Latest, true);
  const paths = source.statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === "paths",
  );
  const member = paths?.members.find(
    (candidate) =>
      candidate.name !== undefined &&
      ts.isStringLiteral(candidate.name) &&
      candidate.name.text === route,
  );
  if (!member) throw new Error(`${route} is not in ${TYPES_FILE}: pick a route api.ts calls`);
  return typesText.slice(0, member.getFullStart()) + typesText.slice(member.getEnd());
}

/** Each type error in api.ts, as `<line>: <message>`, with `typesFile` as the generated types. */
function apiErrors(typesFile: string): string[] {
  const { config } = ts.readConfigFile(resolve(__dirname, "../tsconfig.json"), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, resolve(__dirname, ".."));
  // `next` adds the `next` option of a fetch to RequestInit; a typecheck gets it from
  // next-env.d.ts, which `next typegen` writes and git does not hold.
  options.types = ["next", "node"];
  options.noEmit = true;
  // A build-info file is for `tsc`'s own run; this program reads it nowhere.
  options.incremental = false;

  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, ...rest) =>
    resolve(fileName) === TYPES_FILE
      ? ts.createSourceFile(fileName, typesFile, languageVersion)
      : getSourceFile(fileName, languageVersion, ...rest);

  const program = ts.createProgram([API_FILE], options, host);
  const apiSource = program.getSourceFile(API_FILE);
  return ts.getPreEmitDiagnostics(program, apiSource).map((diagnostic) => {
    const { line } = apiSource!.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    return `${line + 1}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`;
  });
}

/** The line of api.ts that names `route`. */
function lineOf(route: string): number {
  const lines = readFileSync(API_FILE, "utf8").split("\n");
  const found = lines.findIndex((line) => line.includes(`"${route}"`));
  if (found < 0) throw new Error(`api.ts no longer calls ${route}: pick a route it calls`);
  return found + 1;
}

describe("a route removed from the generated types", () => {
  it("type-checks api.ts clean with the types as generated", () => {
    expect(apiErrors(typesText)).toEqual([]);
  }, 60_000);

  it("fails the type check at the call that uses it", () => {
    const errors = apiErrors(withoutRoute(REMOVED_ROUTE));

    // The read around the call may fail too, as its answer's type is lost; the error that
    // names the route sits on the call's own line.
    expect(errors).toContainEqual(
      expect.stringMatching(new RegExp(`^${lineOf(REMOVED_ROUTE)}: .*"${REMOVED_ROUTE}"`)),
    );
  }, 60_000);
});
