#!/usr/bin/env node
// Repository text, JSON, email, private-path, and resource safety checks in Node 24 TypeScript.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { CannotCheckError, checkTree, runSafetySelfTest } from "../scripts/resource_lib.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) {
    return runSafetySelfTest();
  }
  if (args.length > 0) {
    console.error("usage: node tools/checks.ts [--self-test]");
    return 2;
  }
  try {
    const findings = checkTree(root);
    for (const f of findings) console.log(`checks: ${f}`);
    console.log(findings.length === 0 ? "checks: clean" : `checks: ${findings.length} finding(s)`);
    return findings.length === 0 ? 0 : 1;
  } catch (error) {
    if (error instanceof CannotCheckError) {
      console.error(`checks: could not check: ${error.message} (infrastructure, not a finding)`);
      return 2;
    }
    throw error;
  }
}

main().then((code) => {
  process.exitCode = code;
});
