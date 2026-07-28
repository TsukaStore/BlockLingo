import {
  useLayoutEffect,
  useRef,
} from "react";
import type { RefObject } from "react";

import { feedBottomThresholdPx } from "../constants";
import { translate as t } from "../localization";
import type { UiLocale } from "../localization";
import { languageLabel } from "../normalizers";
import type {
  ChatMessage,
  LanguageOption,
  TranslationMode,
  TranslationSetupIssue,
} from "../types";
import {
  translatesIncoming,
  translatesOutgoing,
} from "../translationModes";

export interface MessageFeedProps {
  locale: UiLocale;
  messages: readonly ChatMessage[];
  availableLanguages: readonly LanguageOption[];
  translationMode: TranslationMode;
  setupIssue: TranslationSetupIssue | null;
  canManageSettings: boolean;
  composerInputRef: RefObject<HTMLTextAreaElement | null>;
  forceScrollVersion: number;
  onOpenSettings: () => void;
  onRetry: (message: Readonly<ChatMessage>) => void;
}

export function MessageFeed({
  locale,
  messages,
  availableLanguages,
  translationMode,
  setupIssue,
  canManageSettings,
  composerInputRef,
  forceScrollVersion,
  onOpenSettings,
  onRetry,
}: MessageFeedProps) {
  const feedRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const previousForceScrollRef = useRef(forceScrollVersion);

  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!feed) {
      return;
    }
    const force = previousForceScrollRef.current !== forceScrollVersion;
    previousForceScrollRef.current = forceScrollVersion;
    if (!force && !shouldAutoScrollRef.current) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      feed.scrollTo({
        top: feed.scrollHeight,
        behavior: force ? "smooth" : "auto",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [forceScrollVersion, messages]);

  const handleScroll = () => {
    const feed = feedRef.current;
    if (!feed) {
      return;
    }
    shouldAutoScrollRef.current = (
      feed.scrollHeight
      - feed.scrollTop
      - feed.clientHeight
      < feedBottomThresholdPx
    );
  };

  const handlePrimaryAction = () => {
    if (setupIssue) {
      if (canManageSettings) {
        onOpenSettings();
      }
      return;
    }
    composerInputRef.current?.focus();
  };

  const primaryActionLabel = setupIssue
    ? canManageSettings
      ? t("action.configureTranslation")
      : t("action.waitForHost")
    : t("action.startTyping");

  return (
    <div
      ref={feedRef}
      className="feed"
      id="message-feed"
      tabIndex={-1}
      onScroll={handleScroll}
    >
      {messages.length === 0 ? (
        <div className="empty-state" id="empty-state">
          <div className="signal-plot" aria-hidden="true">
            <span /><span /><span /><span /><span /><span /><span />
            <i />
          </div>
          <span className="empty-state__index">{t("label.channelWaiting")}</span>
          <h2>{t("empty.title")}</h2>
          <p>{t("empty.copy")}</p>
          <button
            id="empty-focus-composer"
            type="button"
            disabled={Boolean(setupIssue && !canManageSettings)}
            onClick={handlePrimaryAction}
          >
            {primaryActionLabel}
          </button>
        </div>
      ) : (
        <ol
          className="message-list"
          id="message-list"
          aria-label={t(
            translationMode === "off"
              ? "feed.ariaRemote"
              : "feed.aria",
          )}
          aria-live="polite"
          aria-relevant="additions"
        >
          {messages.map((message, index) => (
            <MessageItem
              key={message.id}
              locale={locale}
              message={message}
              sequence={index + 1}
              availableLanguages={availableLanguages}
              translationMode={translationMode}
              onRetry={onRetry}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

interface MessageItemProps {
  locale: UiLocale;
  message: Readonly<ChatMessage>;
  sequence: number;
  availableLanguages: readonly LanguageOption[];
  translationMode: TranslationMode;
  onRetry: (message: Readonly<ChatMessage>) => void;
}

function MessageItem({
  locale,
  message,
  sequence,
  availableLanguages,
  translationMode,
  onRetry,
}: MessageItemProps) {
  const direction = message.direction || "incoming";
  const passthrough = (
    message.status === "complete"
    && message.translation === message.text
  );
  const hasError = message.status === "error" || Boolean(message.error);
  const className = [
    "message-item",
    `is-${direction}`,
    ["pending", "queued"].includes(message.status) ? "is-pending" : "",
    message.status === "streaming" ? "is-streaming" : "",
    message.status === "complete" ? "is-complete" : "",
    passthrough ? "is-passthrough" : "",
    hasError ? "has-error" : "",
  ].filter(Boolean).join(" ");
  const hideTranslation = direction === "system" || passthrough;
  const status = statusLabel(message, translationMode);
  const originalLabel = direction === "outgoing"
    ? t("message.myOriginal")
    : direction === "system"
      ? t("message.system")
      : t("message.original");
  const directionLabel = direction === "outgoing"
    ? t("message.directionOutgoing")
    : direction === "system"
      ? t("message.directionSystem")
      : t("message.directionIncoming");

  return (
    <li className={className} data-message-id={message.id}>
      <article className="message">
        <header className="message__meta">
          <span className="message__sequence">
            CH·{String(sequence).padStart(2, "0")}
          </span>
          <strong className="message__sender">
            {localizedSender(message.sender)}
          </strong>
          <span className="message__direction">{directionLabel}</span>
          <time
            className="message__time"
            dateTime={String(message.timestamp || "")}
          >
            {formatTime(message.timestamp, locale)}
          </time>
        </header>
        <div className="message__pair">
          <section className="message__text message__text--original">
            <div className="message__text-label">
              <span>{originalLabel}</span>
              <span className="message__source-language">
                {localizedLanguageLabel(
                  message.sourceLanguage,
                  availableLanguages,
                )}
              </span>
            </div>
            <p className="message__original">{message.text}</p>
          </section>
          <div className="message__bridge" aria-hidden="true" hidden={hideTranslation}>
            <span />
            <svg viewBox="0 0 26 10">
              <path d="M1 5h22M19 1l4 4-4 4" />
            </svg>
          </div>
          <section
            className="message__text message__text--translation"
            hidden={hideTranslation}
          >
            <div className="message__text-label">
              <span>{t("message.translation")}</span>
              <span className="message__target-language">
                {localizedLanguageLabel(
                  message.targetLanguage,
                  availableLanguages,
                )}
              </span>
            </div>
            <p className="message__translation">{message.translation}</p>
            <div className="translation-state" hidden={!status}>
              <span className="translation-state__pulse" aria-hidden="true" />
              <span className="translation-state__label">{status}</span>
            </div>
          </section>
        </div>
        <footer className="message__error" hidden={!hasError}>
          <span>{message.error || t("message.errorFallback")}</span>
          <button
            type="button"
            hidden={direction !== "outgoing"}
            onClick={() => onRetry(message)}
          >
            {t("action.retrySend")}
          </button>
        </footer>
      </article>
    </li>
  );
}

function statusLabel(
  message: Readonly<ChatMessage>,
  translationMode: TranslationMode,
): string {
  const translationExpected = message.direction === "incoming"
    ? translatesIncoming(translationMode)
    : message.direction === "outgoing"
      ? translatesOutgoing(translationMode)
      : false;
  if (message.status === "error") {
    return translationExpected
      ? t("message.translationInterrupted")
      : t("message.sendFailed");
  }
  if (message.status === "streaming") {
    return message.translation
      ? t("message.receivingTranslation")
      : t("message.modelTranslating");
  }
  if (message.status === "pending" || message.status === "queued") {
    return translationExpected
      ? t("message.waitingTranslation")
      : t("message.sending");
  }
  return "";
}

function formatTime(
  value: ChatMessage["timestamp"],
  locale: UiLocale,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "--:--:--";
  }
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function localizedLanguageLabel(
  code: string | null | undefined,
  availableLanguages: readonly LanguageOption[],
): string {
  return !code || code === "auto"
    ? t("language.auto")
    : languageLabel(code, availableLanguages);
}

function localizedSender(sender: string): string {
  return !sender || sender === "玩家"
    ? t("message.player")
    : sender;
}
