import { requiredElementById } from "../dom";
import type { ChatMessage } from "../types";

export type ToastState = "success" | "error";

export class Notifications {
  private readonly toastRegion: HTMLElement;
  private readonly streamAnnouncer: HTMLElement;

  constructor(root: Document = document) {
    this.toastRegion = requiredElementById("toast-region", root);
    this.streamAnnouncer = requiredElementById("stream-announcer", root);
  }

  show(
    title: string,
    copy = "",
    state: ToastState = "success",
  ): void {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.dataset.state = state;

    const content = document.createElement("div");
    const heading = document.createElement("strong");
    const description = document.createElement("span");
    heading.textContent = title;
    description.textContent = copy;
    content.append(heading, description);
    toast.append(content);
    this.toastRegion.append(toast);

    window.setTimeout(() => {
      toast.style.opacity = "0";
      window.setTimeout(() => toast.remove(), 180);
    }, 4_200);
  }

  announceTranslation(message: ChatMessage | null | undefined): void {
    if (!message?.translation) {
      return;
    }
    const label = message.translation === message.text
      ? `${message.sender || "玩家"}：${message.translation}`
      : `${message.sender || "玩家"} 的译文：${message.translation}`;
    this.streamAnnouncer.textContent = "";
    window.setTimeout(() => {
      this.streamAnnouncer.textContent = label;
    }, 40);
  }
}
