import {
  FEED_BOTTOM_THRESHOLD_PX,
  MAX_MESSAGES,
  OPTIMISTIC_MATCH_WINDOW_MS,
} from "../constants";
import { cloneTemplateRoot, requiredElement } from "../dom";
import {
  languageLabel,
  mergeMessage,
  normalizeMessage,
  normalizeTranslationDelta,
  withMessageDefaults,
} from "../normalizers";
import type {
  ChatMessage,
  ChatMessagePatch,
  MessageFeedContext,
} from "../types";

export interface MessageFeedOptions {
  feed: HTMLElement;
  list: HTMLOListElement;
  emptyState: HTMLElement;
  template: HTMLTemplateElement;
  announcer?: HTMLElement;
  getContext: () => MessageFeedContext;
  onRetry: (message: Readonly<ChatMessage>) => void | Promise<void>;
  maxMessages?: number;
  now?: () => number;
  scheduleFrame?: (callback: () => void) => void;
}

export interface UpsertMessageOptions {
  forceScroll?: boolean;
}

export interface UpdateMessageOptions {
  allowStatusRegression?: boolean;
}

interface MessageView {
  item: HTMLLIElement;
  sequence: HTMLElement;
  sender: HTMLElement;
  direction: HTMLElement;
  time: HTMLTimeElement;
  sourceLanguage: HTMLElement;
  targetLanguage: HTMLElement;
  originalLabel: HTMLElement;
  original: HTMLElement;
  translation: HTMLElement;
  bridge: HTMLElement;
  translationSection: HTMLElement;
  translationState: HTMLElement;
  translationStateLabel: HTMLElement;
  errorFooter: HTMLElement;
  errorText: HTMLElement;
  retryButton: HTMLButtonElement;
}

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export class MessageFeed {
  private readonly feed: HTMLElement;
  private readonly list: HTMLOListElement;
  private readonly emptyState: HTMLElement;
  private readonly template: HTMLTemplateElement;
  private readonly announcer?: HTMLElement;
  private readonly getContext: () => MessageFeedContext;
  private readonly onRetry: MessageFeedOptions["onRetry"];
  private readonly maxMessages: number;
  private readonly now: () => number;
  private readonly scheduleFrame: (callback: () => void) => void;
  private readonly messages = new Map<string, ChatMessage>();
  private readonly views = new Map<string, MessageView>();
  private order: string[] = [];

  constructor(options: MessageFeedOptions) {
    this.feed = options.feed;
    this.list = options.list;
    this.emptyState = options.emptyState;
    this.template = options.template;
    this.announcer = options.announcer;
    this.getContext = options.getContext;
    this.onRetry = options.onRetry;
    this.maxMessages = options.maxMessages ?? MAX_MESSAGES;
    this.now = options.now ?? Date.now;
    this.scheduleFrame = options.scheduleFrame ?? defaultScheduleFrame;

    if (!Number.isInteger(this.maxMessages) || this.maxMessages < 1) {
      throw new RangeError("Message history limit must be a positive integer");
    }
    if (!this.list.hasAttribute("aria-live")) {
      this.list.setAttribute("aria-live", "polite");
    }
    if (!this.list.hasAttribute("aria-relevant")) {
      this.list.setAttribute("aria-relevant", "additions");
    }
    this.updateEmptyState();
  }

  get size(): number {
    return this.order.length;
  }

  hasMessage(id: string): boolean {
    return this.messages.has(id);
  }

  getMessage(id: string): ChatMessage | null {
    const message = this.messages.get(id);
    return message ? { ...message } : null;
  }

  snapshot(): ChatMessage[] {
    return this.order.flatMap((id) => {
      const message = this.messages.get(id);
      return message ? [{ ...message }] : [];
    });
  }

  replaceMessages(messages: readonly unknown[]): void {
    this.messages.clear();
    this.views.clear();
    this.order = [];
    this.list.replaceChildren();

    for (const message of messages.slice(-this.maxMessages)) {
      this.upsertMessage(message);
    }
    this.updateSequences();
    this.updateEmptyState();
    this.scrollFeedToBottom(true);
  }

  mergeMessages(messages: readonly unknown[]): void {
    const shouldScroll = this.isNearFeedBottom();
    for (const message of messages.slice(-this.maxMessages)) {
      this.upsertMessage(message);
    }

    this.order.sort((leftId, rightId) => {
      const left = this.messages.get(leftId);
      const right = this.messages.get(rightId);
      return sortableTimestamp(left?.timestamp) - sortableTimestamp(right?.timestamp);
    });
    for (const id of this.order) {
      const view = this.views.get(id);
      if (view) {
        this.list.append(view.item);
      }
    }
    this.updateSequences();
    this.trimMessageHistory();
    this.updateEmptyState();
    if (shouldScroll) {
      this.scrollFeedToBottom(true);
    }
  }

  upsertMessage(
    input: unknown,
    options: UpsertMessageOptions = {},
  ): ChatMessage {
    const context = this.getContext();
    const normalized = normalizeMessage(input, context.playerName);
    if (!normalized.id) {
      normalized.id = this.newLocalId();
    }

    const optimisticId = this.findMatchingOptimistic(normalized);
    if (optimisticId && optimisticId !== normalized.id) {
      this.removeMessage(optimisticId);
    }

    const shouldScroll = options.forceScroll || this.isNearFeedBottom();
    const existing = this.messages.get(normalized.id);
    const next = existing
      ? mergeMessage(existing, normalized)
      : withMessageDefaults(
          normalized,
          context,
          () => this.newLocalId(),
          () => new Date(this.now()),
        );

    if (!existing) {
      this.order.push(next.id);
    }
    this.messages.set(next.id, next);
    this.patchMessageView(next);
    if (!existing) {
      this.updateSequences();
    }
    this.trimMessageHistory();
    this.updateEmptyState();
    if (shouldScroll) {
      this.scrollFeedToBottom(true);
    }
    return { ...next };
  }

  updateMessage(
    id: string,
    patch: ChatMessagePatch,
    options: UpdateMessageOptions = {},
  ): ChatMessage | null {
    if (!id) {
      return null;
    }

    const existing = this.messages.get(id);
    if (!existing) {
      return this.upsertMessage({ id, ...patch });
    }
    const next = mergeMessage(existing, { id, ...patch }, options);
    const shouldScroll = this.isNearFeedBottom();
    this.messages.set(id, next);
    this.patchMessageView(next);
    if (shouldScroll) {
      this.scrollFeedToBottom();
    }
    return { ...next };
  }

  resetMessageForRetry(id: string): ChatMessage | null {
    return this.updateMessage(
      id,
      {
        status: "pending",
        error: "",
        translation: "",
      },
      { allowStatusRegression: true },
    );
  }

  applyTranslationDelta(payload: unknown): ChatMessage | null {
    const delta = normalizeTranslationDelta(payload);
    if (!delta) {
      return null;
    }

    const existing = this.messages.get(delta.id);
    let translation = existing?.translation ?? "";
    if (delta.translation !== undefined) {
      translation = delta.translation;
    } else if (delta.delta !== undefined) {
      translation += delta.delta;
    }
    return this.updateMessage(delta.id, {
      translation,
      targetLanguage: delta.targetLanguage
        ?? existing?.targetLanguage
        ?? this.getContext().settings.userLanguage,
      status: "streaming",
      error: "",
    });
  }

  removeMessage(id: string): boolean {
    if (!this.messages.has(id)) {
      return false;
    }
    this.messages.delete(id);
    this.order = this.order.filter((messageId) => messageId !== id);
    this.views.get(id)?.item.remove();
    this.views.delete(id);
    this.updateSequences();
    this.updateEmptyState();
    return true;
  }

  refresh(): void {
    for (const id of this.order) {
      const message = this.messages.get(id);
      if (message) {
        this.patchMessageView(message);
      }
    }
    this.updateEmptyState();
  }

  announceTranslation(message: Readonly<ChatMessage> | null): void {
    if (!this.announcer || !message?.translation) {
      return;
    }
    const label = message.translation === message.text
      ? `${message.sender || "玩家"}：${message.translation}`
      : `${message.sender || "玩家"} 的译文：${message.translation}`;
    this.announcer.textContent = "";
    globalThis.setTimeout(() => {
      if (this.announcer) {
        this.announcer.textContent = label;
      }
    }, 40);
  }

  scrollFeedToBottom(force = false): void {
    if (!force && !this.isNearFeedBottom()) {
      return;
    }
    this.scheduleFrame(() => {
      this.feed.scrollTo({
        top: this.feed.scrollHeight,
        behavior: force ? "smooth" : "auto",
      });
    });
  }

  private isNearFeedBottom(): boolean {
    return (
      this.feed.scrollHeight
      - this.feed.scrollTop
      - this.feed.clientHeight
      < FEED_BOTTOM_THRESHOLD_PX
    );
  }

  private patchMessageView(message: ChatMessage): void {
    const view = this.views.get(message.id) ?? this.createMessageView(message.id);
    const direction = message.direction || "incoming";
    view.item.classList.toggle("is-incoming", direction === "incoming");
    view.item.classList.toggle("is-outgoing", direction === "outgoing");
    view.item.classList.toggle("is-system", direction === "system");
    view.item.classList.toggle(
      "is-pending",
      ["pending", "queued"].includes(message.status),
    );
    view.item.classList.toggle("is-streaming", message.status === "streaming");
    view.item.classList.toggle("is-complete", message.status === "complete");
    view.item.classList.toggle(
      "has-error",
      message.status === "error" || Boolean(message.error),
    );

    view.sender.textContent = message.sender;
    view.direction.textContent = direction === "outgoing"
      ? "TX / 发出"
      : direction === "system"
        ? "SYS / 系统"
        : "RX / 收到";
    view.time.dateTime = String(message.timestamp || "");
    view.time.textContent = formatTime(message.timestamp);

    const languages = this.getContext().availableLanguages ?? [];
    view.sourceLanguage.textContent = languageLabel(
      message.sourceLanguage,
      languages,
    );
    view.targetLanguage.textContent = languageLabel(
      message.targetLanguage,
      languages,
    );
    view.original.textContent = message.text;
    view.translation.textContent = message.translation;
    view.originalLabel.textContent = direction === "outgoing"
      ? "我的原文"
      : direction === "system"
        ? "系统消息"
        : "原文";

    const passthrough = (
      message.status === "complete"
      && message.translation === message.text
    );
    view.item.classList.toggle("is-passthrough", passthrough);
    view.bridge.hidden = direction === "system" || passthrough;
    view.translationSection.hidden = direction === "system" || passthrough;

    const pendingLabel = this.statusLabel(message);
    view.translationState.hidden = !pendingLabel;
    view.translationStateLabel.textContent = pendingLabel;

    const hasError = message.status === "error" || Boolean(message.error);
    view.errorFooter.hidden = !hasError;
    view.errorText.textContent = message.error
      || "这条消息未能完成翻译。请检查模型连接。";
    view.retryButton.hidden = direction !== "outgoing";
  }

  private createMessageView(id: string): MessageView {
    const { fragment, root: item } = cloneTemplateRoot<HTMLLIElement>(
      this.template,
      ".message-item",
    );
    item.dataset.messageId = id;

    const view: MessageView = {
      item,
      sequence: requiredElement(item, ".message__sequence"),
      sender: requiredElement(item, ".message__sender"),
      direction: requiredElement(item, ".message__direction"),
      time: requiredElement(item, ".message__time"),
      sourceLanguage: requiredElement(item, ".message__source-language"),
      targetLanguage: requiredElement(item, ".message__target-language"),
      originalLabel: requiredElement(
        item,
        ".message__text--original .message__text-label span:first-child",
      ),
      original: requiredElement(item, ".message__original"),
      translation: requiredElement(item, ".message__translation"),
      bridge: requiredElement(item, ".message__bridge"),
      translationSection: requiredElement(
        item,
        ".message__text--translation",
      ),
      translationState: requiredElement(item, ".translation-state"),
      translationStateLabel: requiredElement(
        item,
        ".translation-state__label",
      ),
      errorFooter: requiredElement(item, ".message__error"),
      errorText: requiredElement(item, ".message__error span"),
      retryButton: requiredElement(item, ".message__error button"),
    };
    view.retryButton.addEventListener("click", () => {
      const current = this.messages.get(id);
      if (current) {
        void this.onRetry({ ...current });
      }
    });

    this.list.append(fragment);
    this.views.set(id, view);
    return view;
  }

  private statusLabel(message: Readonly<ChatMessage>): string {
    const relayOnly = !this.getContext().settings.translationEnabled;
    if (message.status === "error") {
      return relayOnly ? "发送失败" : "翻译中断";
    }
    if (message.status === "streaming") {
      return message.translation ? "译文接收中" : "模型正在翻译";
    }
    if (message.status === "pending" || message.status === "queued") {
      return relayOnly ? "正在发送" : "等待翻译";
    }
    return "";
  }

  private updateSequences(): void {
    this.order.forEach((id, index) => {
      const view = this.views.get(id);
      if (view) {
        view.sequence.textContent = `CH·${String(index + 1).padStart(2, "0")}`;
      }
    });
  }

  private updateEmptyState(): void {
    const isEmpty = this.order.length === 0;
    this.emptyState.hidden = !isEmpty;
    this.list.hidden = isEmpty;
  }

  private trimMessageHistory(): void {
    while (this.order.length > this.maxMessages) {
      const oldest = this.order[0];
      if (!oldest) {
        break;
      }
      this.removeMessage(oldest);
    }
  }

  private findMatchingOptimistic(
    message: Readonly<ReturnType<typeof normalizeMessage>>,
  ): string | null {
    if (
      message.direction !== "outgoing"
      || !message.text
      || message.id.startsWith("local-")
    ) {
      return null;
    }

    const now = this.now();
    return this.order.find((id) => {
      const candidate = this.messages.get(id);
      if (
        !candidate?.local
        || candidate.direction !== "outgoing"
        || candidate.text !== message.text
      ) {
        return false;
      }
      const createdAt = timestampMillis(candidate.timestamp);
      const age = now - createdAt;
      return Number.isNaN(createdAt)
        || age < OPTIMISTIC_MATCH_WINDOW_MS;
    }) ?? null;
  }

  private newLocalId(): string {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return `local-${globalThis.crypto.randomUUID()}`;
    }
    return `local-${this.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function formatTime(value: ChatMessage["timestamp"]): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "--:--:--" : timeFormatter.format(date);
}

function timestampMillis(value: ChatMessage["timestamp"] | undefined): number {
  if (value === undefined) {
    return Number.NaN;
  }
  const date = value instanceof Date ? value : new Date(value);
  return date.getTime();
}

function sortableTimestamp(value: ChatMessage["timestamp"] | undefined): number {
  const time = timestampMillis(value);
  return Number.isNaN(time) ? 0 : time;
}

function defaultScheduleFrame(callback: () => void): void {
  if (typeof globalThis.requestAnimationFrame === "function") {
    globalThis.requestAnimationFrame(callback);
    return;
  }
  globalThis.setTimeout(callback, 0);
}
