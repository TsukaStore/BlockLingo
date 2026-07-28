import type { TranslationMode } from "./types";

export const translationModeValues = Object.freeze([
  "off",
  "incoming",
  "bidirectional",
] as const satisfies readonly TranslationMode[]);

export function translatesIncoming(mode: TranslationMode): boolean {
  return mode === "incoming" || mode === "bidirectional";
}

export function translatesOutgoing(mode: TranslationMode): boolean {
  return mode === "bidirectional";
}
