import { translate as t } from "../localization";
import type { TranslationSetupIssue } from "../types";

export interface SetupNoticeProps {
  issue: TranslationSetupIssue | null;
  canManageSettings: boolean;
  onConfigure: () => void;
}

export function SetupNotice({
  issue,
  canManageSettings,
  onConfigure,
}: SetupNoticeProps) {
  if (!issue) {
    return null;
  }
  return (
    <div className="setup-notice" id="setup-notice" role="status">
      <span className="setup-notice__index" aria-hidden="true">CFG·00</span>
      <div>
        <strong id="setup-notice-title">{issue.title}</strong>
        <span id="setup-notice-copy">{issue.copy}</span>
      </div>
      <button
        id="configure-translation"
        type="button"
        hidden={!canManageSettings}
        onClick={onConfigure}
      >
        {t("action.configureTranslation")}
      </button>
    </div>
  );
}
