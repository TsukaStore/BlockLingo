import type { CopyKey, TranslationValues } from "../../localization";
import type { TranslationMode } from "../../types";

export interface SettingsFormState {
  endpoint: string;
  model: string;
  apiKey: string;
  clearApiKey: boolean;
  translationMode: TranslationMode;
  userLanguage: string;
  targetLanguage: string;
  bindAddress: string;
  port: string;
  accessToken: string;
}

export interface LocalizedStatus {
  key?: CopyKey;
  text?: string;
  values?: TranslationValues;
  includeModelLimit?: boolean;
  state?: "pending" | "success" | "error";
}

export interface SettingsFieldErrors {
  endpoint?: CopyKey;
  apiKey?: CopyKey;
  port?: CopyKey;
}
