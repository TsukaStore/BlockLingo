export type UnknownRecord = Record<string, unknown>;

export interface Settings {
  endpoint: string;
  model: string;
  apiKeyConfigured: boolean;
  userLanguage: string;
  targetLanguage: string;
  translationEnabled: boolean;
  bindAddress: string;
  port: number;
  accessTokenConfigured: boolean;
}

export interface LanguageOption {
  code: string;
  label: string;
}

export type MessageDirection = "incoming" | "outgoing" | "system";

export type KnownMessageStatus =
  | "queued"
  | "pending"
  | "streaming"
  | "complete"
  | "error";

export type MessageStatus = KnownMessageStatus | (string & {});

export type MessageTimestamp = string | number | Date;

export interface ChatMessage {
  id: string;
  sender: string;
  text: string;
  translation: string;
  sourceLanguage: string;
  targetLanguage: string;
  direction: MessageDirection;
  timestamp: MessageTimestamp;
  status: MessageStatus;
  error: string;
  local: boolean;
}

export interface NormalizedMessage {
  id: string;
  sender?: string;
  text?: string;
  translation?: string;
  sourceLanguage?: string;
  targetLanguage?: string;
  direction?: MessageDirection;
  timestamp?: MessageTimestamp;
  status?: MessageStatus;
  error?: string;
  local?: boolean;
}

export type ChatMessagePatch = Partial<Omit<ChatMessage, "id">>;

export interface TranslationDelta {
  id: string;
  translation?: string;
  delta?: string;
  targetLanguage?: string;
}

export interface MessageFeedContext {
  playerName: string;
  settings: Settings;
  availableLanguages?: readonly LanguageOption[];
}

export interface MessageRequest {
  text: string;
  targetLanguage?: string;
}

export interface SettingsDraft {
  endpoint?: string;
  model?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  userLanguage: string;
  targetLanguage: string;
  translationEnabled: boolean;
  bindAddress: string;
  port: number;
  accessToken?: string;
}

export interface ModelListRequest {
  endpoint: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface ModelListResponse {
  ok: boolean;
  models: string[];
  count: number;
  latencyMs: number;
}

export interface ConnectionTestRequest {
  endpoint: string;
  model: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface ConnectionTestResponse {
  ok: boolean;
  message: string;
  reply: string;
  model: string;
  latencyMs: number;
}

export interface BootstrapData extends Settings {
  messages: unknown[];
  serverTime?: string;
  authenticated?: boolean;
  canManageSettings?: boolean;
  gameConnected?: boolean;
  shareUrl?: string;
  lanUrl?: string;
}

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline";
