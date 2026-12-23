#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bloodBin = process.env.BLOOD_BIN ?? "blood";
const bloodAnythingBin = process.env.BLOOD_ANYTHING_BIN ?? "blood-anything";

const PORTS = [
  {
    name: "strip_ansi",
    source: "dist/core/text.js",
    fn: "stripAnsi",
    types: "str->str",
  },
  {
    name: "build_compaction_footer",
    source: "src/core/compaction-metadata.ts",
    fn: "buildCompactionFooter",
    types: "i64,i64->str",
  },
  {
    name: "compact_whitespace",
    source: "dist/core/reduce-utils.js",
    fn: "compactWhitespace",
    types: "str->str",
  },
  {
    name: "is_compound_shell_command",
    source: "src/core/command-shell.ts",
    fn: "isCompoundShellCommand",
    types: "str->bool",
  },
  {
    name: "has_sequential_shell_commands",
    source: "src/core/command-shell.ts",
    fn: "hasSequentialShellCommands",
    types: "str->bool",
  },
  {
    name: "is_valid_artifact_id",
    source: "dist/core/artifacts.js",
    fn: "isValidArtifactId",
    types: "str->bool",
  },
];

function buildChildEnv() {
  const env = { ...process.env };
  if (process.env.BLOOD_BIN && (process.env.BLOOD_BIN.includes("/") || process.env.BLOOD_BIN.includes("\\"))) {
    const binDir = dirname(resolve(process.env.BLOOD_BIN));
    env.PATH = env.PATH ? `${binDir}:${env.PATH}` : binDir;
  }
  return env;
}

const childEnv = buildChildEnv();

function run(cmd, args, cwd = repoRoot) {
  execFileSync(cmd, args, { cwd, env: childEnv, stdio: "inherit" });
}

function main() {
  if (!existsSync(join(repoRoot, "dist/core/text.js"))) {
    throw new Error("dist/core/text.js not found. Run `pnpm build` before `pnpm verify:blood`.");
  }

  const workDir = mkdtempSync(join(tmpdir(), "token-glace-blood-pilot-"));
  try {
    process.stdout.write("=== 1. blood-anything doctor ===\n");
    run(bloodAnythingBin, ["doctor"]);

    process.stdout.write("\n=== 2. Blood package check / lint / test / build ===\n");
    const storeDir = join(workDir, "pkg-store");
    const outBin = join(workDir, "token_glace_core");
    const pkgDir = join(repoRoot, "blood/pkg");
    run(bloodBin, ["--db", storeDir, "check"], pkgDir);
    run(bloodBin, ["--db", storeDir, "lint"], pkgDir);
    run(bloodBin, ["--db", storeDir, "test"], pkgDir);
    run(bloodBin, ["--db", storeDir, "build", "-o", outBin], pkgDir);

    process.stdout.write("\n=== 3. Per-function differential gates, properties, challenges & mutation ===\n");
    for (const port of PORTS) {
      process.stdout.write(`\n--- ${port.name} (${port.source} :: ${port.fn}) ---\n`);
      const wsDir = join(workDir, "ports", port.name);
      const portDir = join("blood/ports", port.name);
      run(bloodAnythingBin, [
        "bridge",
        port.source,
        port.fn,
        wsDir,
        "--types",
        port.types,
        "--cases",
        join(portDir, "cases.json"),
        "--port",
        join(portDir, "port.blood"),
      ]);
      run(bloodAnythingBin, ["record", wsDir]);
      run(bloodAnythingBin, ["props", wsDir, join(portDir, "properties.json")]);
      run(bloodAnythingBin, ["gate", wsDir, "--seed", "42", "--count", "100"]);
      run(bloodAnythingBin, ["challenge", wsDir, join(portDir, "challenge.json")]);
      run(bloodAnythingBin, ["mutate", wsDir]);
    }

    process.stdout.write("\n=== 4. CLI app record & app gate (exact stdout/stderr/exit-code) ===\n");
    const appDir = join(workDir, "app-gate");
    run(bloodAnythingBin, ["app", "record", "blood/app/cli-manifest.json", appDir]);
    run(bloodAnythingBin, ["app", "gate", appDir, "--package", "blood/pkg"]);

    process.stdout.write("\nBlood port pilot verification PASSED.\n");
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main();
