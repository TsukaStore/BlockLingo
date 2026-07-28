import {
  maxMessages,
  optimisticMatchWindowMs,
} from "./constants";
import {
  mergeMessage,
  normalizeMessage,
  normalizeTranslationDelta,
  withMessageDefaults,
} from "./normalizers";
import type {
  ChatMessage,
  ChatMessagePatch,
  MessageFeedContext,
} from "./types";

export interface MessageMutation {
  messages: ChatMessage[];
  message: ChatMessage | null;
}

export function replaceMessages(
  inputs: readonly unknown[],
  context: MessageFeedContext,
): ChatMessage[] {
  let messages: ChatMessage[] = [];
  for (const input of inputs.slice(-maxMessages)) {
    messages = upsertMessage(messages, input, context).messages;
  }
  return messages;
}

export function mergeMessages(
  current: readonly ChatMessage[],
  inputs: readonly unknown[],
  context: MessageFeedContext,
): ChatMessage[] {
  let messages = [...current];
  for (const input of inputs.slice(-maxMessages)) {
    messages = upsertMessage(messages, input, context).messages;
  }
  return messages.slice().sort(
    (left, right) => timestampMillis(left.timestamp) - timestampMillis(right.timestamp),
  ).slice(-maxMessages);
}

export function upsertMessage(
  current: readonly ChatMessage[],
  input: unknown,
  context: MessageFeedContext,
  now = Date.now(),
): MessageMutation {
  const normalized = normalizeMessage(input, context.playerName);
  if (!normalized.id) {
    normalized.id = createLocalId(now);
  }

  let messages = [...current];
  const optimisticId = findMatchingOptimistic(messages, normalized, now);
  if (optimisticId && optimisticId !== normalized.id) {
    messages = messages.filter((message) => message.id !== optimisticId);
  }

  const existingIndex = messages.findIndex(
    (message) => message.id === normalized.id,
  );
  const next = existingIndex >= 0
    ? mergeMessage(messages[existingIndex]!, normalized)
    : withMessageDefaults(
        normalized,
        context,
        () => createLocalId(now),
        () => new Date(now),
      );

  if (existingIndex >= 0) {
    messages[existingIndex] = next;
  } else {
    messages.push(next);
  }
  return {
    messages: messages.slice(-maxMessages),
    message: { ...next },
  };
}

export function updateMessage(
  current: readonly ChatMessage[],
  id: string,
  patch: ChatMessagePatch,
  context: MessageFeedContext,
  options: { allowStatusRegression?: boolean } = {},
): MessageMutation {
  if (!id) {
    return { messages: [...current], message: null };
  }
  const existingIndex = current.findIndex((message) => message.id === id);
  if (existingIndex < 0) {
    return upsertMessage(current, { id, ...patch }, context);
  }

  const messages = [...current];
  const next = mergeMessage(
    messages[existingIndex]!,
    { id, ...patch },
    options,
  );
  messages[existingIndex] = next;
  return { messages, message: { ...next } };
}

export function resetMessageForRetry(
  current: readonly ChatMessage[],
  id: string,
  context: MessageFeedContext,
): MessageMutation {
  return updateMessage(
    current,
    id,
    {
      status: "pending",
      error: "",
      translation: "",
    },
    context,
    { allowStatusRegression: true },
  );
}

export function applyTranslationDelta(
  current: readonly ChatMessage[],
  payload: unknown,
  context: MessageFeedContext,
): MessageMutation {
  const delta = normalizeTranslationDelta(payload);
  if (!delta) {
    return { messages: [...current], message: null };
  }
  const existing = current.find((message) => message.id === delta.id);
  let translation = existing?.translation ?? "";
  if (delta.translation !== undefined) {
    translation = delta.translation;
  } else if (delta.delta !== undefined) {
    translation += delta.delta;
  }
  return updateMessage(current, delta.id, {
    translation,
    targetLanguage:
      delta.targetLanguage
      ?? existing?.targetLanguage
      ?? context.settings.userLanguage,
    status: "streaming",
    error: "",
  }, context);
}

export function removeMessage(
  current: readonly ChatMessage[],
  id: string,
): ChatMessage[] {
  return current.filter((message) => message.id !== id);
}

function findMatchingOptimistic(
  messages: readonly ChatMessage[],
  message: Readonly<ReturnType<typeof normalizeMessage>>,
  now: number,
): string | null {
  if (
    message.direction !== "outgoing"
    || !message.text
    || message.id.startsWith("local-")
  ) {
    return null;
  }
  return messages.find((candidate) => {
    if (
      !candidate.local
      || candidate.direction !== "outgoing"
      || candidate.text !== message.text
    ) {
      return false;
    }
    const createdAt = timestampMillis(candidate.timestamp);
    return Number.isNaN(createdAt)
      || now - createdAt < optimisticMatchWindowMs;
  })?.id ?? null;
}

function createLocalId(now: number): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `local-${globalThis.crypto.randomUUID()}`;
  }
  return `local-${now}-${Math.random().toString(36).slice(2)}`;
}

function timestampMillis(value: ChatMessage["timestamp"]): number {
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isNaN(time) ? 0 : time;
}
