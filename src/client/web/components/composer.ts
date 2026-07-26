import { MAX_COMPOSER_HEIGHT_PX } from "../constants";
import { requiredElementById } from "../dom";

export interface TranslationSetupIssue {
  code: "endpoint" | "model";
  title: string;
  copy: string;
}

export interface ComposerOptions {
  getSetupIssue: () => TranslationSetupIssue | null;
  canManageSettings: () => boolean;
  isTranslationEnabled: () => boolean;
  onSubmit: (text: string) => void | Promise<void>;
  onConfigure: () => void | Promise<void>;
  onBlockedSubmit: (issue: TranslationSetupIssue) => void;
}

export class Composer {
  private readonly form: HTMLFormElement;
  private readonly input: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly route: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly characterCount: HTMLElement;
  private readonly setupNotice: HTMLElement;
  private readonly setupNoticeTitle: HTMLElement;
  private readonly setupNoticeCopy: HTMLElement;
  private readonly configureButton: HTMLButtonElement;
  private readonly emptyFocusButton: HTMLButtonElement;
  private composing = false;

  constructor(
    private readonly options: ComposerOptions,
    root: Document = document,
  ) {
    this.form = requiredElementById("composer", root);
    this.input = requiredElementById("message-input", root);
    this.sendButton = requiredElementById("send-message", root);
    this.route = requiredElementById("composer-route", root);
    this.hint = requiredElementById("composer-hint", root);
    this.characterCount = requiredElementById("character-count", root);
    this.setupNotice = requiredElementById("setup-notice", root);
    this.setupNoticeTitle = requiredElementById("setup-notice-title", root);
    this.setupNoticeCopy = requiredElementById("setup-notice-copy", root);
    this.configureButton = requiredElementById("configure-translation", root);
    this.emptyFocusButton = requiredElementById("empty-focus-composer", root);
    this.bindEvents();
  }

  setRoute(targetLanguage: string): void {
    const relayOnly = !this.options.isTranslationEnabled();
    const target = document.createElement("strong");
    target.textContent = relayOnly ? "原文直发" : targetLanguage;
    this.route.replaceChildren(relayOnly ? "跳过翻译 · " : "译往 ", target);
    this.refresh();
  }

  refresh(): void {
    const issue = this.options.getSetupIssue();
    const canManageSettings = this.options.canManageSettings();
    const relayOnly = !this.options.isTranslationEnabled();

    this.setupNotice.hidden = !issue;
    this.configureButton.hidden = !canManageSettings;
    this.setupNoticeTitle.textContent = issue?.title ?? "翻译已就绪";
    this.setupNoticeCopy.textContent = issue?.copy ?? "";
    this.input.placeholder = issue
      ? "可先起草消息；完成翻译设置后发送"
      : "输入消息；Enter 发送，Shift + Enter 换行";
    this.hint.textContent = issue
      ? canManageSettings
        ? "发送前需要完成翻译设置"
        : "等待游戏主机完成翻译设置"
      : relayOnly
        ? "翻译已关闭，消息将原文直发进游戏"
        : "原文与译文都会保留在此频道";
    this.emptyFocusButton.textContent = issue
      ? canManageSettings
        ? "配置翻译"
        : "等待主机配置"
      : "开始输入";
    this.emptyFocusButton.disabled = Boolean(issue && !canManageSettings);
    this.resize();
  }

  focus(): void {
    this.input.focus();
  }

  private bindEvents(): void {
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = this.input.value;
      if (!text.trim()) {
        return;
      }

      const issue = this.options.getSetupIssue();
      if (issue) {
        this.options.onBlockedSubmit(issue);
        if (this.options.canManageSettings()) {
          void this.options.onConfigure();
        }
        return;
      }

      this.input.value = "";
      this.resize();
      void this.options.onSubmit(text);
      this.input.focus();
    });

    this.input.addEventListener("input", () => this.resize());
    this.input.addEventListener("compositionstart", () => {
      this.composing = true;
    });
    this.input.addEventListener("compositionend", () => {
      this.composing = false;
    });
    this.input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.shiftKey || this.composing) {
        return;
      }
      event.preventDefault();
      this.form.requestSubmit();
    });

    this.emptyFocusButton.addEventListener("click", () => {
      if (this.options.getSetupIssue()) {
        void this.options.onConfigure();
        return;
      }
      this.input.focus();
    });
    this.configureButton.addEventListener("click", () => {
      void this.options.onConfigure();
    });
  }

  private resize(): void {
    this.input.style.height = "auto";
    this.input.style.height =
      `${Math.min(this.input.scrollHeight, MAX_COMPOSER_HEIGHT_PX)}px`;
    this.characterCount.textContent = `${this.input.value.length} / 512`;
    this.sendButton.disabled =
      this.input.value.trim().length === 0 ||
      Boolean(this.options.getSetupIssue());
  }
}
