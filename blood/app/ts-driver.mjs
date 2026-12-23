#!/usr/bin/env node

import { isValidArtifactId } from "../../dist/core/artifacts.js";
import { hasSequentialShellCommands, isCompoundShellCommand } from "../../dist/core/command-shell.js";
import { buildCompactionFooter } from "../../dist/core/compaction-metadata.js";
import { compactWhitespace } from "../../dist/core/reduce-utils.js";
import { stripAnsi } from "../../dist/core/text.js";

const utf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  try {
    return utf8Decoder.decode(Buffer.concat(chunks));
  } catch {
    process.stderr.write("error: invalid utf-8 on stdin\n");
    process.exit(1);
  }
}

function parseStrictInt(raw) {
  if (!/^[+-]?\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    return null;
  }
  return value;
}

const args = process.argv.slice(2);
if (args.length === 0) {
  process.stderr.write("usage: token_glace_core <strip-ansi|compact-ws|footer|is-compound|has-sequential|is-artifact-id> [args...]\n");
  process.exit(2);
}

const [cmd, ...rest] = args;

if (cmd === "strip-ansi") {
  const input = await readStdin();
  process.stdout.write(stripAnsi(input));
  process.exit(0);
}

if (cmd === "compact-ws") {
  const input = await readStdin();
  process.stdout.write(`${compactWhitespace(input)}\n`);
  process.exit(0);
}

if (cmd === "footer") {
  if (rest.length < 2) {
    process.stderr.write("usage: token_glace_core footer <rawChars> <reducedChars>\n");
    process.exit(2);
  }
  const rawChars = parseStrictInt(rest[0]);
  const reducedChars = parseStrictInt(rest[1]);
  if (rawChars === null || reducedChars === null || !Number.isSafeInteger(rawChars - reducedChars)) {
    process.stderr.write("error: invalid integer argument\n");
    process.exit(2);
  }
  process.stdout.write(`${buildCompactionFooter(rawChars, reducedChars)}\n`);
  process.exit(0);
}

if (cmd === "is-compound") {
  const target = rest.length > 0 ? rest[0] : await readStdin();
  process.stdout.write(`${isCompoundShellCommand(target) ? "true" : "false"}\n`);
  process.exit(0);
}

if (cmd === "has-sequential") {
  const target = rest.length > 0 ? rest[0] : await readStdin();
  process.stdout.write(`${hasSequentialShellCommands(target) ? "true" : "false"}\n`);
  process.exit(0);
}

if (cmd === "is-artifact-id") {
  if (rest.length < 1) {
    process.stderr.write("usage: token_glace_core is-artifact-id <id>\n");
    process.exit(2);
  }
  process.stdout.write(`${isValidArtifactId(rest[0]) ? "true" : "false"}\n`);
  process.exit(0);
}

process.stderr.write(`error: unknown subcommand: ${cmd}\n`);
process.exit(2);
