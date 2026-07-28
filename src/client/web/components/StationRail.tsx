import { translate as t } from "../localization";
import type { Settings, StationPresentation } from "../types";
import {
  translatesIncoming,
  translatesOutgoing,
} from "../translationModes";

export interface StationRailProps {
  station: StationPresentation;
  settings: Settings;
  languageLabel: (code: string) => string;
}

export function StationRail({
  station,
  settings,
  languageLabel,
}: StationRailProps) {
  const incomingTranslationEnabled = translatesIncoming(
    settings.translationMode,
  );
  const outgoingTranslationEnabled = translatesOutgoing(
    settings.translationMode,
  );
  const userLanguage = incomingTranslationEnabled
    ? languageLabel(settings.userLanguage)
    : t("route.original");
  const targetLanguage = outgoingTranslationEnabled
    ? languageLabel(settings.targetLanguage)
    : t("route.original");
  const noteKey = settings.translationMode === "off"
    ? "rail.noteOff"
    : settings.translationMode === "incoming"
      ? "rail.noteIncoming"
      : "rail.note";

  return (
    <aside className="station-rail" aria-label={t("rail.aria")}>
      <div className="rail-section">
        <span className="rail-kicker">{t("label.station")}</span>
        <strong id="station-name">{station.name}</strong>
        <span className="rail-value" id="station-address">
          {station.address || t("rail.addressLoading")}
        </span>
      </div>

      <div className="rail-section rail-section--route">
        <span className="rail-kicker">{t("label.readIn")}</span>
        <strong id="rail-user-language">{userLanguage}</strong>
        <span className="route-line" aria-hidden="true"><i /></span>
        <span className="rail-kicker">{t("label.sendOut")}</span>
        <strong id="rail-target-language">{targetLanguage}</strong>
      </div>

      <div className="rail-section rail-section--note">
        <span className="rail-kicker">{t("label.fieldNote")}</span>
        <p>{t(noteKey)}</p>
      </div>

      <div className="rail-index" aria-hidden="true">
        <span>RX</span><b /><span>TX</span><b /><span>LLM</span>
      </div>

      <span className="sr-only">
        {incomingTranslationEnabled ? userLanguage : t("route.unchanged")}
      </span>
    </aside>
  );
}
