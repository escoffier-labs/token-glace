#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bloodBin = process.env.BLOOD_BIN ?? "blood";
const bloodAnythingBin = process.env.BLOOD_ANYTHING_BIN ?? "blood-anything";

const REQUIRED_DIST_PAIRS = [
  ["src/core/artifacts.ts", "dist/core/artifacts.js"],
  ["src/core/command-shell.ts", "dist/core/command-shell.js"],
  ["src/core/compaction-metadata.ts", "dist/core/compaction-metadata.js"],
  ["src/core/reduce-utils.ts", "dist/core/reduce-utils.js"],
  ["src/core/text.ts", "dist/core/text.js"],
];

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
    env.PATH = env.PATH ? `${binDir}${delimiter}${env.PATH}` : binDir;
  }
  return env;
}

const childEnv = buildChildEnv();

function run(cmd, args, cwd = repoRoot) {
  execFileSync(cmd, args, { cwd, env: childEnv, stdio: "inherit" });
}

function assertDistFresh() {
  for (const [srcRel, distRel] of REQUIRED_DIST_PAIRS) {
    const srcPath = join(repoRoot, srcRel);
    const distPath = join(repoRoot, distRel);
    if (!existsSync(distPath)) {
      throw new Error(`${distRel} not found. Run \`pnpm build\` before \`pnpm verify:blood\`.`);
    }
    if (existsSync(srcPath) && statSync(srcPath).mtimeMs > statSync(distPath).mtimeMs) {
      throw new Error(`${distRel} is older than ${srcRel}. Run \`pnpm build\` before \`pnpm verify:blood\`.`);
    }
  }
}

function extractTopLevelBlocks(source) {
  return source
    .replace(/\r\n/g, "\n")
    .trim()
    .split(/\n(?=(?:priv|pub) fn )/)
    .map((block) => block.trim())
    .filter((block) => block.startsWith("priv fn ") || block.startsWith("pub fn "));
}

function assertNoPortDrift() {
  const coreSource = readFileSync(join(repoRoot, "blood/pkg/core.blood"), "utf8").replace(/\r\n/g, "\n");
  for (const port of PORTS) {
    const portPath = join(repoRoot, "blood/ports", port.name, "port.blood");
    const portSource = readFileSync(portPath, "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/\bpub fn port\(/, `pub fn ${port.name}(`);
    const blocks = extractTopLevelBlocks(portSource);
    if (blocks.length === 0) {
      throw new Error(`No Blood function blocks found in blood/ports/${port.name}/port.blood`);
    }
    for (const block of blocks) {
      if (!coreSource.includes(block)) {
        const header = block.split("\n", 1)[0];
        throw new Error(
          `Drift detected between blood/ports/${port.name}/port.blood and blood/pkg/core.blood at: ${header}`,
        );
      }
    }
  }
}

function assertInvalidUtf8StdinParity(bloodCliBin) {
  const invalidUtf8 = Buffer.from([0xff, 0xfe]);
  const expectedStderr = "error: invalid utf-8 on stdin\n";
  const tsRes = spawnSync(process.execPath, [join(repoRoot, "blood/app/ts-driver.mjs"), "strip-ansi"], {
    input: invalidUtf8,
    env: childEnv,
  });
  const bloodRes = spawnSync(bloodCliBin, ["strip-ansi"], {
    input: invalidUtf8,
    env: childEnv,
  });

  for (const [label, res] of [
    ["ts-driver.mjs", tsRes],
    ["token_glace_core", bloodRes],
  ]) {
    if (res.status !== 1) {
      throw new Error(`${label} invalid-UTF-8 stdin exited with ${String(res.status)}, expected 1`);
    }
    if ((res.stdout?.length ?? 0) !== 0) {
      throw new Error(`${label} invalid-UTF-8 stdin produced unexpected stdout`);
    }
    if (res.stderr?.toString("utf8") !== expectedStderr) {
      throw new Error(
        `${label} invalid-UTF-8 stdin stderr was ${JSON.stringify(res.stderr?.toString("utf8"))}, expected ${JSON.stringify(expectedStderr)}`,
      );
    }
  }
}

function main() {
  assertDistFresh();
  assertNoPortDrift();

  const workDir = mkdtempSync(join(tmpdir(), "token-glace-blood-pilot-"));
  const pkgDir = join(repoRoot, "blood/pkg");
  const pkgBloodDir = join(pkgDir, ".blood");
  const hadPkgBloodDir = existsSync(pkgBloodDir);

  try {
    process.stdout.write("=== 1. blood-anything doctor ===\n");
    run(bloodAnythingBin, ["doctor"]);

    process.stdout.write("\n=== 2. Blood package check / lint / test / build ===\n");
    const storeDir = join(workDir, "pkg-store");
    const outBin = join(workDir, "token_glace_core");
    run(bloodBin, ["--db", storeDir, "check"], pkgDir);
    run(bloodBin, ["--db", storeDir, "lint"], pkgDir);
    run(bloodBin, ["--db", storeDir, "test"], pkgDir);
    run(bloodBin, ["--db", storeDir, "build", "-o", outBin], pkgDir);

    process.stdout.write("\n=== 3. Per-function differential gates, properties, challenges & advisory mutation ===\n");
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
    assertInvalidUtf8StdinParity(outBin);

    process.stdout.write("\nBlood port pilot verification PASSED.\n");
  } finally {
    rmSync(workDir, { recursive: true, force: true });
    if (!hadPkgBloodDir && existsSync(pkgBloodDir)) {
      rmSync(pkgBloodDir, { recursive: true, force: true });
    }
  }
}

main();
