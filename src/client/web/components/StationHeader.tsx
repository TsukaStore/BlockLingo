import { translate as t } from "../localization";
import type { UiLocale } from "../localization";
import type {
  ConnectionPresentation,
  StationPresentation,
} from "../types";

export interface StationHeaderProps {
  locale: UiLocale;
  connection: ConnectionPresentation;
  station: StationPresentation;
  canManageSettings: boolean;
  onToggleLocale: () => void;
  onCopyPairingAddress: () => void;
  onOpenSettings: () => void;
}

export function StationHeader({
  locale,
  connection,
  station,
  canManageSettings,
  onToggleLocale,
  onCopyPairingAddress,
  onOpenSettings,
}: StationHeaderProps) {
  const settingsLabel = t("action.openSettings");
  const switchToEnglish = locale === "zh-CN";
  const localeLabel = switchToEnglish
    ? t("locale.englishShort")
    : t("locale.chineseShort");
  const localeTitle = switchToEnglish
    ? t("locale.switchToEnglish")
    : t("locale.switchToChinese");
  const connectionLabels = {
    connecting: t("link.connecting"),
    connected: t("link.connected"),
    reconnecting: t("link.reconnecting"),
    offline: t("link.offline"),
  };

  return (
    <header className="station-header">
      <a className="brand" href="/" aria-label={t("brand.home")}>
        <span className="brand__mark" aria-hidden="true">
          <span>BL</span>
          <span>26·2</span>
        </span>
        <span className="brand__copy">
          <span>BLOCKLINGO / FIELD LINK</span>
          <strong>{t("brand.subtitle")}</strong>
        </span>
      </a>

      <div className="station-header__actions">
        <div
          className="link-state"
          id="link-state"
          role="status"
          aria-live="polite"
          data-state={connection.state}
        >
          <span className="link-state__lamp" aria-hidden="true" />
          <span>
            <span className="link-state__eyebrow">{t("label.linkStatus")}</span>
            <strong id="link-state-label">
              {connectionLabels[connection.state]}
            </strong>
          </span>
        </div>

        <button
          className="locale-button"
          id="toggle-locale"
          type="button"
          aria-label={localeTitle}
          title={localeTitle}
          onClick={onToggleLocale}
        >
          <span id="locale-toggle-label">{localeLabel}</span>
        </button>

        <button
          className="pair-button"
          id="copy-share-link"
          type="button"
          aria-label={t("action.copyPairing")}
          title={t("action.copyPairing")}
          hidden={!station.shareUrl || !canManageSettings}
          onClick={onCopyPairingAddress}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 12.5 11.5 9a4 4 0 0 1 5.7 5.7l-2.5 2.5a4 4 0 0 1-5.7 0M16 11.5 12.5 15a4 4 0 0 1-5.7-5.7l2.5-2.5a4 4 0 0 1 5.7 0" />
          </svg>
          <span>{t("action.copyPairing")}</span>
        </button>

        <button
          className="tune-button"
          id="open-settings"
          type="button"
          aria-label={settingsLabel}
          title={settingsLabel}
          aria-haspopup="dialog"
          onClick={onOpenSettings}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6" />
          </svg>
          <span>{settingsLabel}</span>
        </button>
      </div>
    </header>
  );
}
