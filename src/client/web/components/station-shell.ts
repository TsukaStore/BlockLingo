import { requiredElementById } from "../dom";
import type { Settings } from "../types";

export interface StationPresentation {
  name: string;
  address: string;
  shareUrl: string;
}

export class StationShell {
  private readonly stationName: HTMLElement;
  private readonly stationAddress: HTMLElement;
  private readonly railUserLanguage: HTMLElement;
  private readonly railTargetLanguage: HTMLElement;
  private readonly routeSource: HTMLElement;
  private readonly routeDestination: HTMLElement;
  private readonly copyShareLink: HTMLButtonElement;
  private readonly openSettingsButton: HTMLButtonElement;
  private shareUrl = "";
  private canManageSettings = true;

  constructor(root: Document = document) {
    this.stationName = requiredElementById("station-name", root);
    this.stationAddress = requiredElementById("station-address", root);
    this.railUserLanguage = requiredElementById("rail-user-language", root);
    this.railTargetLanguage = requiredElementById("rail-target-language", root);
    this.routeSource = requiredElementById("route-source", root);
    this.routeDestination = requiredElementById("route-destination", root);
    this.copyShareLink = requiredElementById("copy-share-link", root);
    this.openSettingsButton = requiredElementById("open-settings", root);
  }

  onOpenSettings(handler: () => void): void {
    this.openSettingsButton.addEventListener("click", handler);
  }

  onCopyPairingAddress(handler: (shareUrl: string) => void): void {
    this.copyShareLink.addEventListener("click", () => {
      if (this.shareUrl) {
        handler(this.shareUrl);
      }
    });
  }

  setManagementEnabled(enabled: boolean): void {
    this.canManageSettings = enabled;
    this.openSettingsButton.hidden = false;
    const label = enabled ? "调谐设置" : "查看设置";
    this.openSettingsButton.querySelector("span")?.replaceChildren(label);
    this.openSettingsButton.title = enabled ? "调谐设置" : "查看设置（只读）";
    this.openSettingsButton.setAttribute(
      "aria-label",
      enabled ? "调谐设置" : "查看设置（只读）",
    );
    this.copyShareLink.hidden = !this.shareUrl || !enabled;
  }

  setStation(station: StationPresentation): void {
    this.shareUrl = station.shareUrl;
    this.stationName.textContent = station.name;
    this.stationAddress.textContent = station.address;
    this.copyShareLink.hidden =
      !this.shareUrl || !this.canManageSettings;
  }

  setRoute(
    settings: Settings,
    languageLabel: (code: string) => string,
  ): void {
    const userLanguage = languageLabel(settings.userLanguage);
    const targetLanguage = languageLabel(settings.targetLanguage);
    const relayOnly = !settings.translationEnabled;
    this.railUserLanguage.textContent = userLanguage;
    this.railTargetLanguage.textContent = targetLanguage;
    this.routeSource.textContent = relayOnly ? "原文" : "任意语言";
    this.routeDestination.textContent = relayOnly ? "原样显示" : userLanguage;
  }
}
