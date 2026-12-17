import { estimatePromptTokens, wrapUntrustedContextXml } from './sanitizer.ts';
import type { SanitizedClassificationInputItem, SynthesisSummaryInput } from './types.ts';

export const MAX_SAFE_INPUT_TOKENS_PER_CALL = 4500; // Stays comfortably below Groq Free 8,000 TPM ceiling

export function assembleClassificationBatch(items: readonly SanitizedClassificationInputItem[]): {
  wrappedBlock: string;
  estimatedTokens: number;
  within8kTpmCeiling: boolean;
} {
  const wrappedBlock = wrapUntrustedContextXml(items);
  const systemHeaderTokens = 280;
  const estimatedTokens = estimatePromptTokens(wrappedBlock) + systemHeaderTokens;
  return {
    wrappedBlock,
    estimatedTokens,
    within8kTpmCeiling: estimatedTokens <= MAX_SAFE_INPUT_TOKENS_PER_CALL,
  };
}

export function assemblePeriodSynthesisPrompt(input: SynthesisSummaryInput): {
  promptText: string;
  estimatedTokens: number;
  within8kTpmCeiling: boolean;
} {
  const payload = JSON.stringify(input);
  const promptText = [
    'SYSTEM RULES: Summarize strictly from measured JSON below. NEVER invent scores, durations, or percentages. Cite evidence IDs.',
    '<DETERMINISTIC_FACTS_JSON>',
    payload,
    '</DETERMINISTIC_FACTS_JSON>',
  ].join('\n');
  const estimatedTokens = estimatePromptTokens(promptText);
  return {
    promptText,
    estimatedTokens,
    within8kTpmCeiling: estimatedTokens <= MAX_SAFE_INPUT_TOKENS_PER_CALL,
  };
}
