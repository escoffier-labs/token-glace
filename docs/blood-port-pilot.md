# Blood Port Pilot for Token Glace Core

This document describes Token Glace's bounded, additive [Blood](https://blood-lang.org/) port pilot verified with [`vincentkoc/blood-anything`](https://github.com/vincentkoc/blood-anything).

The existing TypeScript CLI, package exports, reducers, and CI gates remain the source of truth and are unchanged. No callers are routed to Blood in this pilot.

## Pinned Toolchain Versions

| Tool | Version / Identifier | Notes |
| --- | --- | --- |
| `blood` | `0.0.19` (`#5e13f0cd`, store vintage `#c0ae8ad1`) | Pre-alpha Linux x86-64 release from `anomalyco/blood` `v0.0.19` |
| `@vincentkoc/blood-anything` | `0.1.2` | Installed in a disposable local toolchain path (not committed) |
| `clang` | `18.1.8` (Ubuntu Clang 18) | Meets Blood's Clang 16+ requirement |
| `node` | `v24.22.3` | Meets `blood-anything`'s Node 24+ requirement |

## Candidate Selection

### Static Inventory (`blood-anything plan .` / `analyze .`)

Running `blood-anything plan . --json` and `blood-anything analyze . --json` across the repository scanned **627** top-level functions (5 test files were skipped by `blood-anything`'s TypeScript parser):

| Scope | Total | `automatic` | `needs_types` | `manual` | `outside_contract` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Whole repo | 627 | 0 | 6 | 25 | 596 |
| `src/core/` | 125 | 0 | 1 | 15 | 109 |

Why `automatic` is `0`: Token Glace's pure scalar helpers rely on regular expressions, template strings, `Intl.Segmenter`, nonlocal `Set`/`RegExp` constants, or `for` loops that `blood-anything` conservatively classifies as `manual` rather than auto-drafting.

### Workload Profiling (`blood-anything worth-it dist scripts/bench.mjs`)

`blood-anything worth-it . scripts/bench.mjs` reported `No matching calls found` because `scripts/bench.mjs` imports compiled ESM modules from `dist/`. Profiling the built output with `blood-anything worth-it dist scripts/bench.mjs` (203.76 ms fixture workload) ranked the hottest core functions:

| Rank | Function | Calls | Inclusive | Ceiling | `plan` Decision | Pilot Status |
| ---: | --- | ---: | ---: | ---: | --- | --- |
| 1 | `core/text.js` `countTextChars` | 500 | 4.39% | 1.046x | `manual` | Deferred (needs UAX #29 grapheme segmentation) |
| 2 | `core/classify.js` `resolveRuleMatch` | 136 | 4.09% | 1.043x | `outside_contract` | Deferred (object/array inputs) |
| 7 | `core/command-shell.js` `tokenizeCommand` | 1012 | 1.20% | 1.012x | `outside_contract` | Deferred (returns `string[]`) |
| 9 | `core/text.js` `stripAnsi` | 409 | 0.73% | 1.007x | `manual` | **Ported** |
| 17 | `core/command-shell.js` `stripLeadingCdPrefix` | 151 | 0.14% | 1.001x | `manual` | Deferred (multi-step shell prefix parser) |
| 22 | `core/command-shell.js` `isCompoundShellCommand` | 187 | 0.07% | 1.001x | `manual` | **Ported** |
| 24 | `core/command-shell.js` `hasSequentialShellCommands` | 135 | 0.06% | 1.001x | `manual` | **Ported** |
| 26 | `core/reduce-utils.js` `compactWhitespace` | 4 | 0.02% | 1.000x | `manual` | **Ported** |
| — | `core/compaction-metadata.ts` `buildCompactionFooter` | — | — | — | `manual` | **Ported** (canonical wrap footer formatter) |
| — | `core/artifacts.ts` `isValidArtifactId` | — | — | — | `manual` | **Ported** (artifact path-safety boundary) |

### Why This 6-Function Slice Matters

1. **`stripAnsi`** (`src/core/text.ts:43`): Runs on terminal output before line normalization and rule matching (#9 hottest function in the fixture benchmark, 409 calls).
2. **`buildCompactionFooter`** (`src/core/compaction-metadata.ts:41`): Produces the neutral, non-instructional compaction footer appended to compacted wrap payloads.
3. **`compactWhitespace`** (`src/core/reduce-utils.ts:6`): Normalizes ASCII and Unicode whitespace in reducer summaries.
4. **`isCompoundShellCommand`** (`src/core/command-shell.ts:181`): Enforces Token Glace's safety invariant that compound shell pipelines/chains are classified accurately (187 calls in benchmark).
5. **`hasSequentialShellCommands`** (`src/core/command-shell.ts:185`): Distinguishes sequential command chains (`&&`, `||`, `;`, `\n`) from single pipes (`|`) (135 calls in benchmark).
6. **`isValidArtifactId`** (`src/core/artifacts.ts:103`): Validates stored artifact IDs (`/^tj_[0-9a-f-]{12}$/iu`) before constructing filesystem paths.

## Source Layout

```text
blood/
├── pkg/
│   ├── package.blood          # Blood package manifest ("token_glace_core")
│   ├── core.blood             # 6 ported core functions + 5 native Blood unit tests
│   └── main.blood             # Native Blood CLI entry point over fixture inputs/stdin
├── ports/                     # Per-function Blood ports, cases, properties, and challenges
│   ├── strip_ansi/
│   ├── build_compaction_footer/
│   ├── compact_whitespace/
│   ├── is_compound_shell_command/
│   ├── has_sequential_shell_commands/
│   └── is_valid_artifact_id/
└── app/
    ├── ts-driver.mjs          # Reference Node CLI importing Token Glace's dist/core/*.js
    └── cli-manifest.json      # 41-case blood-anything app record / app gate matrix
```

## Verification Evidence

### Native Blood Package (`blood/pkg`)

- `blood check`: `ok: check`
- `blood lint`: `ok: 0 lint findings`
- `blood test`: `ok listed=0 picked=5 executed=5 passed=5 failed=0 skipped=0 refused=0`
- `blood build`: `ok: built token_glace_core.main`

### Per-Function Differential Gates (`--seed 42 --count 100`)

All 6 ports were bridged, recorded against the TypeScript/compiled original, property-frozen, gated on recorded + 100 fresh + 100 nearby inputs, challenged with adversarial cases, and mutation-tested:

| Port | Original Target | Gate (`--seed 42 --count 100`) | Frozen Properties | Challenge | Mutation (`blood-anything mutate`, advisory) |
| --- | --- | --- | --- | --- | --- |
| `strip_ansi` | `dist/core/text.js` `stripAnsi` | **PASS** 210/210 (10 rec, 100 fresh, 100 near) | 2/2 | **PASS** 25/25 (10 rec, 15 ch) | 2 detected, 1 survived, 5 inconclusive |
| `build_compaction_footer` | `src/core/compaction-metadata.ts` `buildCompactionFooter` | **PASS** 207/207 (7 rec, 100 fresh, 100 near) | 2/2 | **PASS** 18/18 (7 rec, 11 ch) | 0 detected, 1 survived (`>` → `>=`, equivalent when equal) |
| `compact_whitespace` | `dist/core/reduce-utils.js` `compactWhitespace` | **PASS** 206/206 (6 rec, 100 fresh, 100 near) | 3/3 | **PASS** 13/13 (6 rec, 7 ch) | 6 detected, 2 survived, 0 inconclusive |
| `is_compound_shell_command` | `src/core/command-shell.ts` `isCompoundShellCommand` | **PASS** 211/211 (11 rec, 100 fresh, 100 near) | 1/1 | **PASS** 23/23 (11 rec, 12 ch) | 7 detected (5 rec, 2 add), 0 survived, 1 inconclusive |
| `has_sequential_shell_commands` | `src/core/command-shell.ts` `hasSequentialShellCommands` | **PASS** 211/211 (11 rec, 100 fresh, 100 near) | 1/1 | **PASS** 22/22 (11 rec, 11 ch) | 7 detected (5 rec, 2 add), 0 survived, 1 inconclusive |
| `is_valid_artifact_id` | `dist/core/artifacts.js` `isValidArtifactId` | **PASS** 211/211 (11 rec, 100 fresh, 100 near) | 1/1 | **PASS** 18/18 (11 rec, 7 ch) | 8 detected, 0 survived, 0 inconclusive |

Total: **1,256/1,256** gate calls matched, **119/119** recorded+challenge calls matched, **10/10** properties frozen. Note that `blood-anything mutate` is **advisory / non-gating**: it exits `0` even when surviving or inconclusive mutants remain.

### CLI Application Gate (`blood-anything app record` / `app gate`)

`blood-anything app gate` compiled `blood/pkg` in a clean build directory and compared exact stdout bytes, stderr bytes, and exit codes against `blood/app/ts-driver.mjs` across all 41 fixture cases (all 6 subcommands, stdin & argv modes including `has-sequential` stdin, BOM-prefixed UTF-8 stdin, ANSI CSI/OSC-BEL/OSC-ST/incomplete/stray-ESC sequences, ASCII & Unicode `\s` whitespace, quoted & escaped shell commands, valid/invalid artifact IDs, signed/`-0`/`±MAX_SAFE_INTEGER`/unsafe-difference/out-of-range/overflow integer parsing, and exit-code-2 argument/usage errors):

- Result: **PASS 41/41 matched (`first_mismatch: null`)**
- Strict invalid-UTF-8 stdin parity check: **PASS** (both `blood/app/ts-driver.mjs` and compiled `token_glace_core` reject `[0xff, 0xfe]` with stderr `"error: invalid utf-8 on stdin\n"`, empty stdout, and exit code `1`)

## Limitations, Sampled vs. Unsampled Coverage, and Residuals

- **Sampled vs. unsampled:** Differential gates check recorded fixtures, 100 seeded random inputs, 100 nearby mutations, and curated challenge cases per function. Passing gates provide empirical parity evidence on those samples, not a formal proof over all inputs. `blood-anything challenge` wire encoding rejects NUL (`\u0000`) in strings and integers outside signed 32-bit; NUL-in-OSC is covered by `blood/pkg/core.blood` native unit tests, and `±MAX_SAFE_INTEGER` / `i64` overflow boundaries are covered by the CLI `app gate`.
- **Scalar & CLI contract limitations:**
  - `buildCompactionFooter` operates on `i64` in Blood vs. IEEE-754 `number` in JavaScript. Both `blood/pkg/main.blood` and `blood/app/ts-driver.mjs` enforce JS safe-integer bounds (`[-9007199254740991, 9007199254740991]`) on both arguments and require the derived omitted difference (`raw - reduced`) to be a safe integer, emitting `"error: invalid integer argument\n"` (exit `2`) on malformed, out-of-range, overflow, or unsafe-difference inputs. This prevents `i64` subtraction overflow and IEEE-754 rounding divergence in `build_compaction_footer`.
  - `stripAnsi` and `compactWhitespace` operate on valid UTF-8 `str` inputs; lone UTF-16 surrogates (which JavaScript strings can hold but valid UTF-8 cannot) are outside the UTF-8 contract.
  - **Strict UTF-8 stdin contract:** Both `blood/pkg/main.blood` and `blood/app/ts-driver.mjs` enforce fatal UTF-8 decoding on stdin (`"error: invalid utf-8 on stdin\n"`, exit `1`). Token Glace's TypeScript runtime (`Buffer.toString("utf8")`) instead performs lossy U+FFFD replacement on raw invalid UTF-8 bytes from noisy terminal output; any future runtime cutover for `stripAnsi` must handle invalid UTF-8 bytes explicitly.
  - Modules with relative `.js` ESM imports (`src/core/text.ts`, `src/core/reduce-utils.ts`, `src/core/artifacts.ts`) are recorded against their compiled `dist/core/*.js` targets because `blood-anything`'s local dependency resolver checks for the imported `.js` path on disk. `scripts/verify-blood-pilot.mjs` verifies that all 5 required `dist/core/*.js` files exist and are at least as new as their `src/core/*.ts` sources, and asserts zero drift between `blood/pkg/core.blood` and `blood/ports/*/port.blood`.
- **Unsupported / deferred functions left in TypeScript:**
  - `countTextChars` and `countTerminalCells` (`src/core/text.ts`) depend on `Intl.Segmenter` UAX #29 grapheme cluster segmentation and Unicode East Asian Width / Emoji tables.
  - `reduceExecutionWithRules`, `resolveRuleMatch`, `classifyExecution`, `tokenizeCommand`, `splitTopLevelCommandChain`, and `normalizeLines` take or return structured objects/arrays (`outside_contract` for scalar `blood-anything` function gates).
  - All host adapters (`src/hosts/`), artifact storage I/O (`src/core/artifacts.ts`), and CLI orchestration (`src/cli/`) remain in TypeScript.
- **No runtime cutover:** Blood is not required by `pnpm verify`, `pnpm build`, or existing CI workflows.

## Running Locally

Requires Node 24+, Clang 16+, Blood `0.0.19` (`blood` on `PATH` or `BLOOD_BIN`), and `@vincentkoc/blood-anything` `0.1.2` (`blood-anything` on `PATH` or `BLOOD_ANYTHING_BIN`).

```sh
pnpm build
pnpm verify:blood
```

`scripts/verify-blood-pilot.mjs` runs all checks inside a temporary directory and removes build/workspace artifacts on exit.
