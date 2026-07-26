import { requiredElementById } from "../dom";
import type { ConnectionState } from "../types";

export interface ConnectionDetail {
  title?: string;
  message?: string;
}

export class ConnectionStatus {
  private readonly linkState: HTMLElement;
  private readonly linkStateLabel: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly noticeTitle: HTMLElement;
  private readonly noticeCopy: HTMLElement;
  private readonly retryButton: HTMLButtonElement;

  constructor(root: Document = document) {
    this.linkState = requiredElementById("link-state", root);
    this.linkStateLabel = requiredElementById("link-state-label", root);
    this.notice = requiredElementById("connection-notice", root);
    this.noticeTitle = requiredElementById("connection-notice-title", root);
    this.noticeCopy = requiredElementById("connection-notice-copy", root);
    this.retryButton = requiredElementById("retry-connection", root);
  }

  onRetry(handler: () => void): void {
    this.retryButton.addEventListener("click", handler);
  }

  set(state: ConnectionState, detail: ConnectionDetail = {}): void {
    this.linkState.dataset.state = state;

    const labels: Record<ConnectionState, string> = {
      connecting: "正在接入",
      connected: "已连接游戏",
      reconnecting: "正在重连",
      offline: "连接中断",
    };
    this.linkStateLabel.textContent = labels[state];

    if (state === "connected") {
      this.notice.hidden = true;
      return;
    }

    this.notice.hidden = false;
    if (state === "connecting") {
      this.noticeTitle.textContent = "正在接入游戏";
      this.noticeCopy.textContent = "正在载入聊天记录并建立流式连接。";
      this.retryButton.hidden = true;
      return;
    }

    this.retryButton.hidden = false;
    if (state === "reconnecting") {
      this.noticeTitle.textContent = "实时连接暂时中断";
      this.noticeCopy.textContent =
        detail.message ?? "浏览器会自动重连；已显示的消息不会丢失。";
      return;
    }

    this.noticeTitle.textContent = detail.title ?? "无法连接到游戏";
    this.noticeCopy.textContent =
      detail.message ?? "请确认游戏与 BlockLingo 仍在运行，然后重试。";
  }
}
