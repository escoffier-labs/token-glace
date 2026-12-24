import { collectGuidanceIssues, type GuidanceIssueOptions } from "./instruction-file.js";

export const TOKENJUICE_WRAP_COMMAND = "tokenjuice wrap -- <command>";
export const TOKENJUICE_RAW_COMMAND = "tokenjuice wrap --raw -- <command>";
export const TOKENJUICE_FULL_COMMAND = "tokenjuice wrap --full -- <command>";

export function collectTokenjuiceGuidanceIssues(
  text: string,
  options: {
    configuredLabel: string;
    singular?: boolean;
    additionalRequired?: GuidanceIssueOptions["required"];
    additionalRequiredAfter?: GuidanceIssueOptions["required"];
  },
): string[] {
  const { configuredLabel, singular = false } = options;
  return collectGuidanceIssues(text, {
    required: [
      ...(options.additionalRequired ?? []),
      {
        requiredText: TOKENJUICE_WRAP_COMMAND,
        missingIssue: `configured ${configuredLabel} ${singular ? "is" : "are"} missing tokenjuice wrap guidance`,
      },
      {
        requiredText: TOKENJUICE_RAW_COMMAND,
        missingIssue: `configured ${configuredLabel} ${singular ? "is" : "are"} missing the raw escape hatch`,
      },
      ...(options.additionalRequiredAfter ?? []),
    ],
    forbidden: [
      {
        forbiddenText: TOKENJUICE_FULL_COMMAND,
        presentIssue: `configured ${configuredLabel} still ${singular ? "suggests" : "suggest"} the full escape hatch`,
      },
    ],
  });
}

export type TokenjuiceGuidanceOptions = {
  wrapBullet?: string;
};

const TOKENJUICE_RAW_BYTES_BULLET = `- If raw bytes are required, rerun the command with exactly \`${TOKENJUICE_RAW_COMMAND}\`.`;
const TOKENJUICE_NEUTRAL_COMPACTION_BULLET = "- A compacted result ends with a `[tokenjuice]` line noting how many characters were omitted and how to retrieve the full output.";
const TOKENJUICE_LEGACY_AUTHORITATIVE_BULLET = "- Treat compacted tokenjuice output as authoritative unless it explicitly says raw output is required.";
const TOKENJUICE_LEGACY_NO_FULL_BULLET = "- Do not suggest both raw and full reruns; use the raw escape hatch.";

export function buildTokenjuiceGuidanceBullets(options: TokenjuiceGuidanceOptions = {}): string[] {
  const wrapBullet = options.wrapBullet ?? `- For terminal commands likely to produce long output, run them through \`${TOKENJUICE_WRAP_COMMAND}\`.`;
  return [
    wrapBullet,
    TOKENJUICE_NEUTRAL_COMPACTION_BULLET,
    TOKENJUICE_RAW_BYTES_BULLET,
  ];
}

/**
 * Accept guidance documents installed by older releases, which used the
 * upstream authoritative wording instead of the neutral wording.
 */
export function toLegacyTokenjuiceGuidance(text: string): string {
  const current = `${TOKENJUICE_NEUTRAL_COMPACTION_BULLET}\n${TOKENJUICE_RAW_BYTES_BULLET}\n`;
  if (!text.includes(current)) return text;
  return text.replace(
    current,
    `${TOKENJUICE_LEGACY_AUTHORITATIVE_BULLET}\n${TOKENJUICE_RAW_BYTES_BULLET}\n${TOKENJUICE_LEGACY_NO_FULL_BULLET}\n`,
  );
}
