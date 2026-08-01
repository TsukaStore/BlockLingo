import { translate as t } from "../../localization";
import type { SettingsFormState } from "./settingsTypes";

export interface LanAccessSectionProps {
  form: SettingsFormState;
  readOnly: boolean;
  portError?: string;
  accessTokenHint: string;
  onBindAddressChange: (value: string) => void;
  onPortChange: (value: string) => void;
  onAccessTokenChange: (value: string) => void;
}

export function LanAccessSection({
  form,
  readOnly,
  portError,
  accessTokenHint,
  onBindAddressChange,
  onPortChange,
  onAccessTokenChange,
}: LanAccessSectionProps) {
  return (
    <section
      className="settings-section"
      id="settings-section-lan"
      aria-labelledby="lan-heading"
    >
      <div className="section-heading">
        <span>03</span>
        <div>
          <h3 id="lan-heading">{t("settings.lanHeading")}</h3>
          <p>{t("settings.lanSubheading")}</p>
        </div>
      </div>

      <div className="field-grid field-grid--network">
        <div className="field">
          <label htmlFor="bind-address">{t("settings.bindAddress")}</label>
          <select
            id="bind-address"
            name="bindAddress"
            value={form.bindAddress}
            disabled={readOnly}
            onChange={(event) => onBindAddressChange(event.currentTarget.value)}
          >
            <option value="0.0.0.0">{t("settings.bindLan")}</option>
            <option value="127.0.0.1">{t("settings.bindLocal")}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="server-port">{t("settings.port")}</label>
          <input
            id="server-port"
            name="port"
            type="number"
            inputMode="numeric"
            min={1024}
            max={65535}
            step={1}
            value={form.port}
            required
            aria-describedby="server-port-error"
            aria-invalid={Boolean(portError)}
            disabled={readOnly}
            onChange={(event) => onPortChange(event.currentTarget.value)}
          />
          <span
            className="field__error"
            id="server-port-error"
            hidden={!portError}
          >
            {portError}
          </span>
        </div>
      </div>

      <div className="field field--wide">
        <label htmlFor="access-token">{t("settings.accessToken")}</label>
        <input
          id="access-token"
          name="accessToken"
          type="password"
          autoComplete="new-password"
          minLength={16}
          maxLength={512}
          pattern="[A-Za-z0-9._~\-]{16,512}"
          title={t("settings.accessTokenTitle")}
          value={form.accessToken}
          placeholder={t("settings.accessTokenPlaceholder")}
          aria-describedby="access-token-state"
          disabled={readOnly}
          onChange={(event) => (
            onAccessTokenChange(event.currentTarget.value)
          )}
        />
        <span className="field__help" id="access-token-state">
          {accessTokenHint}
        </span>
      </div>
    </section>
  );
}
