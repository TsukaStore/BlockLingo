import {
  lazy,
  Suspense,
  useCallback,
  useRef,
} from "react";

import { useLocale } from "./LocaleProvider";
import { Composer } from "./components/Composer";
import { ConnectionNotice } from "./components/ConnectionNotice";
import { MessageFeed } from "./components/MessageFeed";
import { SetupNotice } from "./components/SetupNotice";
import { StationHeader } from "./components/StationHeader";
import { StationRail } from "./components/StationRail";
import { ToastRegion } from "./components/ToastRegion";
import { translate as t } from "./localization";
import { languageLabel as resolveLanguageLabel } from "./normalizers";
import { translatesIncoming } from "./translationModes";
import type { ChatMessage } from "./types";
import { useBlockLingoApp } from "./useBlockLingoApp";

const SettingsDialog = lazy(async () => {
  const module = await import("./components/SettingsDialog");
  return { default: module.SettingsDialog };
});

export function App() {
  const { locale, toggleLocale } = useLocale();
  const app = useBlockLingoApp(locale);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);

  const languageLabel = useCallback((code: string) => (
    !code || code === "auto"
      ? t("language.auto")
      : resolveLanguageLabel(code, app.availableLanguages)
  ), [app.availableLanguages, locale]);

  const handleCopyPairingAddress = useCallback(() => {
    void app.copyPairingAddress();
  }, [app.copyPairingAddress]);

  const handleRetryConnection = useCallback(() => {
    void app.retryConnection();
  }, [app.retryConnection]);

  const handleRetryMessage = useCallback((message: Readonly<ChatMessage>) => {
    void app.sendMessage(message.text, message.id);
  }, [app.sendMessage]);

  const handleSubmitMessage = useCallback((text: string) => {
    void app.sendMessage(text);
  }, [app.sendMessage]);

  const incomingTranslationEnabled = translatesIncoming(
    app.settings.translationMode,
  );
  const userLanguage = languageLabel(app.settings.userLanguage);
  const targetLanguage = languageLabel(app.settings.targetLanguage);

  return (
    <>
      <a className="skip-link" href="#message-feed">
        {t("nav.skipToMessages")}
      </a>

      <div className="app-shell" id="app-shell">
        <StationHeader
          locale={locale}
          connection={app.connection}
          station={app.station}
          canManageSettings={app.canManageSettings}
          onToggleLocale={toggleLocale}
          onCopyPairingAddress={handleCopyPairingAddress}
          onOpenSettings={app.openSettings}
        />

        <main className="workspace" id="main-content">
          <StationRail
            settings={app.settings}
            languageLabel={languageLabel}
          />

          <section className="chat-panel" aria-labelledby="chat-heading">
            <header className="channel-strip">
              <div className="channel-strip__heading">
                <span className="channel-strip__label">
                  {t("label.activeChannel")}
                </span>
                <h1 id="chat-heading">
                  {t(
                    app.settings.translationMode === "off"
                      ? "channel.remoteTitle"
                      : "channel.title",
                  )}
                </h1>
              </div>
              <div
                className="route-summary"
                aria-label={t("route.aria")}
              >
                <span className="channel-strip__label">
                  {t("channel.routeLabel")}
                </span>
                <span className="route-summary__path">
                  <span id="route-source">
                    {incomingTranslationEnabled
                      ? t("route.anyLanguage")
                      : t("route.original")}
                  </span>
                  <span className="route-summary__separator" aria-hidden="true">
                    →
                  </span>
                  <strong id="route-destination">
                    {incomingTranslationEnabled
                      ? userLanguage
                      : t("route.unchanged")}
                  </strong>
                </span>
              </div>
            </header>

            <ConnectionNotice
              connection={app.connection}
              onRetry={handleRetryConnection}
            />

            <SetupNotice
              issue={app.setupIssue}
              canManageSettings={app.canManageSettings}
              onConfigure={app.openSettings}
            />

            <MessageFeed
              locale={locale}
              messages={app.messages}
              availableLanguages={app.availableLanguages}
              translationMode={app.settings.translationMode}
              setupIssue={app.outgoingSetupIssue}
              canManageSettings={app.canManageSettings}
              composerInputRef={composerInputRef}
              forceScrollVersion={app.forceScrollVersion}
              onOpenSettings={app.openSettings}
              onRetry={handleRetryMessage}
            />

            <Composer
              inputRef={composerInputRef}
              setupIssue={app.outgoingSetupIssue}
              canManageSettings={app.canManageSettings}
              translationMode={app.settings.translationMode}
              targetLanguage={targetLanguage}
              onSubmit={handleSubmitMessage}
              onConfigure={app.openSettings}
            />
          </section>
        </main>
      </div>

      {app.settingsOpen ? (
        <Suspense fallback={null}>
          <SettingsDialog
            open
            api={app.api}
            settings={app.settings}
            availableModels={app.availableModels}
            availableLanguages={app.availableLanguages}
            canManageSettings={app.canManageSettings}
            onClose={app.closeSettings}
            onSettingsApplied={app.applySettings}
            onRefreshBootstrap={app.refreshBootstrap}
            onShowToast={app.showToast}
          />
        </Suspense>
      ) : null}

      <ToastRegion
        toasts={app.toasts}
        announcement={app.announcement}
        onRemove={app.removeToast}
      />
    </>
  );
}
