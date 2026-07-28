import { translate as t } from "../localization";
import type { ConnectionPresentation } from "../types";

export interface ConnectionNoticeProps {
  connection: ConnectionPresentation;
  onRetry: () => void;
}

export function ConnectionNotice({
  connection,
  onRetry,
}: ConnectionNoticeProps) {
  if (connection.state === "connected") {
    return null;
  }

  const reconnecting = connection.state === "reconnecting";
  const connecting = connection.state === "connecting";
  const title = connection.title
    ?? (connection.titleKey ? t(connection.titleKey) : undefined)
    ?? (
      connecting
        ? t("connection.connectingTitle")
        : reconnecting
          ? t("connection.interruptedTitle")
          : t("connection.offlineTitle")
    );
  const copy = connection.message
    ?? (connection.messageKey ? t(connection.messageKey) : undefined)
    ?? (
      connecting
        ? t("connection.connectingCopy")
        : reconnecting
          ? t("connection.reconnectingCopy")
          : t("connection.offlineCopy")
    );

  return (
    <div className="connection-notice" id="connection-notice" role="alert">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 8v5M12 17h.01M10.3 3.8 2.5 17.3A2 2 0 0 0 4.2 20h15.6a2 2 0 0 0 1.7-2.7L13.7 3.8a2 2 0 0 0-3.4 0Z" />
      </svg>
      <div>
        <strong id="connection-notice-title">{title}</strong>
        <span id="connection-notice-copy">{copy}</span>
      </div>
      <button
        id="retry-connection"
        type="button"
        hidden={connecting}
        onClick={onRetry}
      >
        {t("action.retry")}
      </button>
    </div>
  );
}
