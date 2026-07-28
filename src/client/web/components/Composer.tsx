import {
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  FormEvent,
  KeyboardEvent,
  RefObject,
} from "react";

import { maxComposerHeightPx } from "../constants";
import { translate as t } from "../localization";
import type {
  TranslationMode,
  TranslationSetupIssue,
} from "../types";
import { translatesOutgoing } from "../translationModes";

export interface ComposerProps {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setupIssue: TranslationSetupIssue | null;
  canManageSettings: boolean;
  translationMode: TranslationMode;
  targetLanguage: string;
  onSubmit: (text: string) => void;
  onConfigure: () => void;
}

export function Composer({
  inputRef,
  setupIssue,
  canManageSettings,
  translationMode,
  targetLanguage,
  onSubmit,
  onConfigure,
}: ComposerProps) {
  const [text, setText] = useState("");
  const composingRef = useRef(false);
  const relayOnly = !translatesOutgoing(translationMode);
  const messageLength = relayOnly ? Array.from(text).length : text.length;
  const messageLimit = relayOnly ? 256 : 512;
  const directMessageTooLong = relayOnly && messageLength > messageLimit;
  const disabled = (
    text.trim().length === 0
    || Boolean(setupIssue)
    || directMessageTooLong
  );
  const placeholder = setupIssue
    ? t("setup.draftPlaceholder")
    : t("setup.inputPlaceholder");

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.style.height = "auto";
    input.style.height =
      `${Math.min(input.scrollHeight, maxComposerHeightPx)}px`;
  }, [inputRef, placeholder, text]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) {
      if (setupIssue && canManageSettings) {
        onConfigure();
      }
      return;
    }
    const submittedText = text;
    setText("");
    onSubmit(submittedText);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key !== "Enter"
      || event.shiftKey
      || composingRef.current
    ) {
      return;
    }
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  return (
    <form className="composer" id="composer" onSubmit={submit}>
      <div className="composer__topline">
        <label htmlFor="message-input">{t("composer.label")}</label>
        <span id="composer-route">
          {relayOnly ? t("composer.bypass") : t("composer.toTarget")}
          <strong>
            {relayOnly ? t("composer.originalDirect") : targetLanguage}
          </strong>
        </span>
      </div>
      <div className="composer__field">
        <textarea
          ref={inputRef}
          id="message-input"
          name="text"
          rows={1}
          maxLength={512}
          value={text}
          placeholder={placeholder}
          required
          aria-describedby="composer-hint"
          aria-invalid={directMessageTooLong || undefined}
          onChange={(event) => setText(event.currentTarget.value)}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          className="send-button"
          id="send-message"
          type="submit"
          disabled={disabled}
        >
          <span>{t("action.send")}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m5 12 13-7-4 14-2.7-5.3L5 12Zm6.3 1.7L18 5" />
          </svg>
        </button>
      </div>
      <div className="composer__meta">
        <span id="composer-hint">
          {directMessageTooLong
            ? t("setup.originalLimit")
            : setupIssue
            ? canManageSettings
              ? t("setup.manageRequired")
              : t("setup.hostRequired")
            : relayOnly
              ? t(
                translationMode === "incoming"
                  ? "setup.incomingOnly"
                  : "setup.remoteOnly",
              )
              : t("setup.historyPreserved")}
        </span>
        <span id="character-count">
          {messageLength} / {messageLimit}
        </span>
      </div>
    </form>
  );
}
