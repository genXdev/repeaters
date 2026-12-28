import { h } from "../../../../../shared/typescript/AppComponents/jsxRuntime.js";
import { classNames } from "../../../../../shared/typescript/AppComponents/classNames.js";
import { RepeaterMapPluginComponentBase } from "../core/RepeaterMapPlugin.js";
import type { RepeaterMapPluginContext } from "../core/RepeaterMapPlugin.js";
import {
  getEffectiveRepeaterCallsign,
  getEffectiveRepeaterName
} from "../shared/pj2nosHelper.js";
import type { RepeaterFeedId } from "../shared/RepeaterWorkerProtocol.js";
import type { IMapImageOverlay } from "../maps/RepeaterMapContext.js";
import type {
  ReceiverSqlState,
  RepeaterCachedState,
  TransmitterInfo,
  VoterSqlStateEvent
} from "../shared/RepeaterModels.js";
import {
  getAvailableHistoryEvents,
  getVoterSqlState
} from "../shared/HistoryReplay.js";
import {
  dispatchRepeaterEvent,
  Pj2NosBrandingChangedEventName,
  RepeaterHistoryStateEventName,
  RepeaterLanguageChangedEventName,
  RepeaterReceiverClickEventName,
  RepeaterReceiverHoverEventName,
  RepeaterTimelineControlEventName
} from "../shared/RepeaterEvents.js";
import type {
  RepeaterHistoryStateDetail,
  RepeaterReceiverEventDetail
} from "../shared/RepeaterEvents.js";
import { getRepeaterLanguage, translateRepeater } from "../shared/RepeaterTranslations.js";
import { getRepeaterSiteInfoScale, RepeaterSiteInfoBaseWidthEm } from "../shared/RepeaterPlatform.js";
import { PluginEnablementService } from "../core/PluginEnablementService.js";
import {
  formatFrequencyMhz,
  translateRelocatedBounds,
  translateRelocatedLocation
} from "./support/PluginHelpers.js";

const SiteInfoPluginId: string = "siteInfoOverlayProvider";
const SmartValuesSettingKey: string = "smartValues";
const PersistenceSource: string = "site-info";

interface ColumnsRowOptions {
  label: string;
  value: string;
  suffix?: string;
  title?: string;
  clickable?: boolean;
  selected?: boolean;
  onClick?: () => void;
}

function columnsRow(options: ColumnsRowOptions): HTMLElement {
  const titleProps = "title" in options ? { title: options.title } : {};
  const clickProps = "onClick" in options ? { onClick: options.onClick } : {};
  return (
    <div
      className={classNames("columns", options.clickable && "clickable", options.selected && "selected")}
      {...titleProps}
      {...clickProps}
    >
      <div className="title">{options.label}</div>
      <div className="value">
        {options.value}
        {options.suffix !== undefined ? <span className="valueSfx">{options.suffix}</span> : null}
      </div>
    </div>
  );
}

const siteInfoStyles: string = `
:host {
    position: absolute;
    left: 0;
    top: 0;
    bottom: var(--repeater-timeline-height, 0em);
    width: ${RepeaterSiteInfoBaseWidthEm}em;
    z-index: 3500;
    display: block;
    overflow: hidden;
    box-sizing: border-box;
    background: linear-gradient(to bottom, var(--repeater-color-site-info-bg-top) 0%, var(--repeater-color-site-info-bg-bottom) 100%);
    color: var(--repeater-color-text);
    font-family: var(--repeater-font-family);
    text-shadow: 1px 1px 2px var(--repeater-color-site-info-text-shadow);
}

.bg {
    position: absolute;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    background-size: cover;
    background-position: 50% 0%;
    background-repeat: no-repeat;
}

.bg-tint {
    position: absolute;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    background-color: var(--repeater-color-site-info-tint);
}

.content {
    position: relative;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    box-sizing: border-box;
    padding: 0.5em;
    font-size: 140%;
    line-height: 1.25;
}

h2 {
    color: var(--repeater-color-text);
    font-size: 1.5em;
    line-height: 1.2;
    margin: 0.1em 0 0.1em 0;
}

h3 {
    color: var(--repeater-color-text);
    font-size: 75%;
    line-height: 1.2;
    font-style: italic;
    margin: 0.1em 0 0.3em 0;
}

.homepage {
    color: var(--repeater-color-text);
    text-decoration: none;
    font-size: 70%;
    display: inline-block;
    margin-bottom: 0.4em;
}

.section {
    display: block;
    margin-bottom: 0.5em;
}

.columns {
    display: flex;
    align-items: stretch;
    background-color: var(--repeater-color-site-info-column-bg);
    border-left: var(--repeater-color-site-info-border-light) solid 1px;
    border-top: var(--repeater-color-site-info-border-light) solid 1px;
    border-bottom: var(--repeater-color-site-info-border-dark) solid 1px;
    border-right: var(--repeater-color-site-info-border-dark) solid 1px;
    box-sizing: border-box;
    padding: 0.15em 0.2em 0.2em 0.2em;
    line-height: 1.25;
}

.columns.clickable {
    cursor: pointer;
}

.columns.clickable:hover {
    background-color: var(--repeater-color-site-info-column-hover);
}

.title {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 80%;
    color: var(--repeater-color-text);
    text-shadow: 1px 1px 4px var(--repeater-color-site-info-text-shadow);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.value {
    flex: 0 0 auto;
    max-width: 50%;
    text-align: right;
    font-size: 80%;
    color: var(--repeater-color-text);
    padding-left: 0.3em;
    padding-right: 0.4em;
    box-sizing: border-box;
    text-shadow: 1px 1px 4px var(--repeater-color-site-info-text-shadow);
}

.valueSfx {
    margin-left: 0.3em;
}

.sectionTitle {
    padding-bottom: 0.5em;
    margin-bottom: 0.3em;
    margin-top: 0.8em;
    font-size: 75%;
    color: var(--repeater-color-text);
}

.smart-values {
    padding: 0.15em 0.2em;
}

.level-row {
    cursor: pointer;
    font-size: 80%;
    padding: 0.05em 0.2em;
}

.level-row.active {
    background-color: var(--repeater-color-site-info-column-selected);
}

.level-row.active .level-name,
.level-row.active .level-value {
    font-weight: bold;
}

.level-name,
.level-value {
    color: var(--repeater-color-site-info-receiver-list-text);
    text-shadow: 1px 1px 1px var(--repeater-color-site-info-receiver-list-text-shadow), 0 0 0.35em var(--repeater-color-site-info-receiver-list-text-shadow);
}

.level-value {
    float: right;
}

.timeline-shortcuts {
    display: none;
}

:host(.timeline-visible) .timeline-shortcuts {
    display: block;
}

.columns.selected {
    background-color: var(--repeater-color-site-info-column-selected);
}

.full {
    width: 100%;
}

select {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--repeater-color-input-border);
    border-radius: 0.2em;
    background-color: var(--repeater-color-input-bg);
    color: var(--repeater-color-input-text);
    font-family: inherit;
    font-size: 80%;
    cursor: pointer;
}

select option {
    color: var(--repeater-color-input-text);
    background-color: var(--repeater-color-input-bg);
}
`;

export class RepeaterSiteInfoPlugin extends RepeaterMapPluginComponentBase {

  protected get subscribedTopics(): string[] {
    return ["Voter:sql_state"];
  }

  protected get requiredFeeds(): RepeaterFeedId[] {
    return ["live"];
  }

  protected static get ownStyles(): ReadonlyArray<string> {
    return [siteInfoStyles];
  }

  private contentElement: HTMLElement | null = null;
  private backgroundElement: HTMLElement | null = null;
  private smartValues: boolean = false;
  private lastVoterState: VoterSqlStateEvent | null = null;
  private historicalVoterState: VoterSqlStateEvent | null = null;
  private liveReceiverId: string | null = null;
  private historicalReceiverId: string | null = null;
  private historical: boolean = false;
  private hoveredReceiverId: string | null = null;
  private pinnedReceiverId: string | null = null;
  private selectedTxId: string | null = null;
  private selectedCoverageSetId: string | null = null;
  private coverageOverlay: IMapImageOverlay | null = null;

  protected render(): void {
    this.contentElement = <div className="content" />;
    this.contentElement.addEventListener("mouseover", this.onSmartValueMouseOver);
    this.contentElement.addEventListener("mouseout", this.onSmartValueMouseOut);
    this.contentElement.addEventListener("click", this.onSmartValueClick);
    const background: HTMLElement = <div className="bg" />;
    this.backgroundElement = background;
    this.Shadow.replaceChildren(
      background,
      <div className="bg-tint" />,
      this.contentElement
    );
  }

  protected onPluginAttached(context: RepeaterMapPluginContext): void {
    this.smartValues = PluginEnablementService.getSetting<boolean>(
      SiteInfoPluginId, SmartValuesSettingKey, false) === true;
    this.updateSiteInfoScale();
    this.onWindow("resize", this.updateSiteInfoScale);
    this.onWindow("orientationchange", this.updateSiteInfoScale);
    this.onRepeaterWindowEvent(RepeaterLanguageChangedEventName, this.onLanguageChanged);
    this.onRepeaterWindowEvent(Pj2NosBrandingChangedEventName, this.onPj2NosBrandingChanged);
    this.onRepeaterWindowEvent(RepeaterHistoryStateEventName, this.onHistoryState);
    this.onRepeaterWindowEvent(RepeaterReceiverHoverEventName, this.onReceiverHover);
    this.onRepeaterWindowEvent(RepeaterReceiverClickEventName, this.onReceiverClick);
    if (this.lastVoterState !== null) {
      this.liveReceiverId = this.pickActiveReceiver(this.lastVoterState.rx);
    }
    this.updateAutoBackground();
    this.refresh();
  }

  protected onPluginDetached(): void {
    this.setMapViewPersistencePaused(false, PersistenceSource);
    this.contentElement?.removeEventListener("mouseover", this.onSmartValueMouseOver);
    this.contentElement?.removeEventListener("mouseout", this.onSmartValueMouseOut);
    this.contentElement?.removeEventListener("click", this.onSmartValueClick);
    this.historicalVoterState = null;
    this.hoveredReceiverId = null;
    this.pinnedReceiverId = null;
    this.removeCoverageOverlay();
  }

  private onReceiverHover = (detail: RepeaterReceiverEventDetail | undefined): void => {
    if (!detail || detail.repeaterId !== this.repeaterId) return;
    this.hoveredReceiverId = detail.receiverId;
    this.updateAutoBackground();
  };

  private onReceiverClick = (detail: RepeaterReceiverEventDetail | undefined): void => {
    if (!detail || detail.repeaterId !== this.repeaterId || !detail.receiverId) return;
    this.togglePinnedReceiver(detail.receiverId);
  };

  private togglePinnedReceiver(receiverId: string): void {
    this.pinnedReceiverId = this.pinnedReceiverId === receiverId ? null : receiverId;
    this.updateAutoBackground();
  }

  private smartValueReceiverRow(event: Event): HTMLElement | null {
    const target = event.target as HTMLElement | null;
    return target?.closest<HTMLElement>(".level-row[data-receiver-id]") ?? null;
  }

  private onSmartValueMouseOver = (event: MouseEvent): void => {
    const row = this.smartValueReceiverRow(event);
    if (!row) return;

    const related = event.relatedTarget as Node | null;
    if (related && row.contains(related)) return;

    const receiverId: string | undefined = row.dataset.receiverId;
    if (!receiverId || this.hoveredReceiverId === receiverId) return;

    this.hoveredReceiverId = receiverId;
    this.updateAutoBackground();
  };

  private onSmartValueMouseOut = (event: MouseEvent): void => {
    const row = this.smartValueReceiverRow(event);
    if (!row) return;

    const related = event.relatedTarget as Node | null;
    if (related && row.contains(related)) return;

    const receiverId: string | undefined = row.dataset.receiverId;
    if (!receiverId || this.hoveredReceiverId !== receiverId) return;

    this.hoveredReceiverId = null;
    this.updateAutoBackground();
  };

  private onSmartValueClick = (event: MouseEvent): void => {
    const row = this.smartValueReceiverRow(event);
    const receiverId: string | undefined = row?.dataset.receiverId;
    if (receiverId) this.togglePinnedReceiver(receiverId);
  };

  private pickActiveReceiver(rxState: Record<string, ReceiverSqlState> | undefined): string | null {
    if (!rxState || !this.isPluginAttached) return null;

    const context: RepeaterMapPluginContext = this.pluginContext;
    const declaredOrder: string[] = context.profile.raw.rxlist ?? context.info.rxlist ?? [];
    const receiverIds: string[] = Array.from(new Set<string>([
      ...declaredOrder,
      ...Object.keys(context.profile.raw.rx ?? {}),
      ...Object.keys(context.info.rx ?? {}),
      ...Object.keys(rxState)
    ]));

    let bestId: string | null = null;
    let bestRank: number = 0;
    let bestLevel: number = -Infinity;

    for (const receiverId of receiverIds) {
      const receiverState = rxState[receiverId];
      if (!receiverState) continue;

      const rank: number = receiverState.sql === "active" ? 2 : receiverState.sql === "open" ? 1 : 0;
      if (rank === 0) continue;

      const level: number = Number(receiverState.lvl ?? 0);
      if (rank > bestRank || (rank === bestRank && level > bestLevel)) {
        bestId = receiverId;
        bestRank = rank;
        bestLevel = level;
      }
    }

    return bestId;
  }

  private receiverImageUrl(receiverId: string | null): string | null {
    if (!receiverId || !this.isPluginAttached) return null;

    const context: RepeaterMapPluginContext = this.pluginContext;
    const receiver = context.profile.raw.rx?.[receiverId] ?? context.info.rx?.[receiverId];
    const locationName: string | undefined = receiver?.location;
    if (!locationName) return null;

    return context.profile.locationImageUrls.get(locationName) ?? null;
  }

  private updateAutoBackground(): void {
    if (!this.isPluginAttached || this.selectedTxId !== null) return;

    const autoReceiverId: string | null = this.historical ? this.historicalReceiverId : this.liveReceiverId;
    const receiverId: string | null = this.hoveredReceiverId ?? this.pinnedReceiverId ?? autoReceiverId;
    this.setBackgroundImage(this.receiverImageUrl(receiverId) ?? this.pluginContext.profile.defaultLocationImageUrl);
  }

  private onHistoryState = (detail: RepeaterHistoryStateDetail): void => {
    if (!detail || detail.repeaterId !== this.repeaterId) return;

    this.historical = detail.active;
    if (detail.active && detail.state?.available) {
      const voterEvent: VoterSqlStateEvent | undefined = getVoterSqlState(getAvailableHistoryEvents(detail));
      this.historicalVoterState = voterEvent ?? null;
      this.historicalReceiverId = this.pickActiveReceiver(voterEvent?.rx);
    } else {
      this.historicalVoterState = null;
      this.historicalReceiverId = null;
    }

    this.updateAutoBackground();
    if (this.smartValues) this.refreshSmartValues();
  };

  private removeCoverageOverlay(): void {
    this.coverageOverlay?.remove();
    this.coverageOverlay = null;
  }

  private setBackgroundImage(url: string): void {
    if (this.backgroundElement) {
      this.backgroundElement.style.backgroundImage = "url('" + url + "')";
    }
  }

  private handleTxClick(txId: string, tx: TransmitterInfo): void {
    if (!this.isPluginAttached) return;

    if (this.selectedTxId === txId) {
      this.setMapViewPersistencePaused(false, PersistenceSource);
      this.selectedTxId = null;
      this.selectedCoverageSetId = null;
      this.removeCoverageOverlay();
      this.updateAutoBackground();
      this.refresh();
      return;
    }

    this.selectedTxId = txId;
    const coverageSetList: string[] = tx.map?.coverage?.setList ?? [];
    if (!this.selectedCoverageSetId || !coverageSetList.includes(this.selectedCoverageSetId)) {
      this.selectedCoverageSetId = coverageSetList.length > 0 ? coverageSetList[0] : null;
    }
    this.applySelectedTx();
    const location = this.pluginContext.profile.raw.location?.[tx.location];
    if (location) {
      const translated = translateRelocatedLocation(this.pluginContext.profile, { lat: location.lat, lon: location.lon });
      this.setMapViewPersistencePaused(true, PersistenceSource);
      this.mapContext.panTo(translated.lat, translated.lon);
    }
    this.refresh();
  }

  private applySelectedTx(): void {
    if (!this.isPluginAttached) return;

    this.removeCoverageOverlay();
    const context: RepeaterMapPluginContext = this.pluginContext;
    const txId: string | null = this.selectedTxId;
    const tx: TransmitterInfo | undefined = txId ? context.profile.raw.tx?.[txId] : undefined;

    if (!tx) {
      this.updateAutoBackground();
      return;
    }

    this.setBackgroundImage(context.profile.locationImageUrls.get(tx.location) ?? context.profile.defaultLocationImageUrl);

    const coverage = tx.map?.coverage;
    if (!coverage?.set || coverage.setList.length === 0) return;

    const selectedSetId: string | null = this.selectedCoverageSetId;
    const setId: string = selectedSetId && coverage.set[selectedSetId]
      ? selectedSetId
      : coverage.setList[0];
    const coverageSet = coverage.set[setId];
    if (!coverageSet) return;

    this.selectedCoverageSetId = setId;
    const imageUrl: string | undefined = context.profile.coverageImageUrls.get(coverageSet.imageUrl);
    if (!imageUrl) return;

    this.coverageOverlay = this.mapContext.createImageOverlay({
      bounds: translateRelocatedBounds(context.profile, coverage.bounds),
      imageUrl: imageUrl,
      opacity: 1
    });
  }

  private updateSiteInfoScale = (): void => {
    this.style.fontSize = getRepeaterSiteInfoScale() + "em";
  };

  private onLanguageChanged = (): void => {
    this.refresh();
  };

  private onPj2NosBrandingChanged = (): void => {
    this.refresh();
  };

  protected onVoterSqlState(repeaterId: string, payload: VoterSqlStateEvent): void {
    this.lastVoterState = payload;
    if (this.isPluginAttached) {
      this.liveReceiverId = this.pickActiveReceiver(payload.rx);
      if (!this.historical) this.updateAutoBackground();
    }
    if (this.smartValues) this.refreshSmartValues();
  }

  protected onRepeaterSnapshot(repeaterId: string, state: RepeaterCachedState): void {
    const event: VoterSqlStateEvent | undefined = getVoterSqlState(state?.live?.events, true);
    if (event) {
      this.lastVoterState = event;
      if (this.isPluginAttached) {
        this.liveReceiverId = this.pickActiveReceiver(event.rx);
        if (!this.historical) this.updateAutoBackground();
      }
      if (this.smartValues) this.refreshSmartValues();
    }
  }

  private setSmartValues(visible: boolean): void {
    this.smartValues = visible;
    PluginEnablementService.setSetting(SiteInfoPluginId, SmartValuesSettingKey, visible);
    if (!visible) {
      this.pinnedReceiverId = null;
      this.updateAutoBackground();
    }
    this.refresh();
  }

  private refresh(): void {
    if (!this.contentElement || !this.isPluginAttached) return;

    const header: HTMLElement = this.renderHeader();
    if (this.smartValues) {
      const smartContainer: HTMLElement = <div className="section smart-values" />;
      this.contentElement.replaceChildren(
        header,
        this.renderSmartValuesToggle(false),
        smartContainer);
      this.refreshSmartValues();
      return;
    }

    const sections: HTMLElement[] = this.renderFrequencySections();
    const transmitterSection: HTMLElement | null = this.renderTransmitterSection();
    if (transmitterSection) sections.push(transmitterSection);
    const coverageSelector: HTMLElement | null = this.renderCoverageSelector();
    if (coverageSelector) sections.push(coverageSelector);
    sections.push(this.renderSmartValuesToggle(true));
    sections.push(this.renderTimelineShortcuts());

    this.contentElement.replaceChildren(header, ...sections);
  }

  private renderHeader(): HTMLElement {
    const context: RepeaterMapPluginContext = this.pluginContext;
    const profile = context.profile.raw;
    const language: string = getRepeaterLanguage();
    const translatedName: string | undefined = context.profile.translations[language]?.name;
    const callsign: string = getEffectiveRepeaterCallsign(
      this.repeaterId,
      profile.callsign.toUpperCase());
    const name: string = getEffectiveRepeaterName(
      this.repeaterId,
      translatedName ?? profile.name);
    return (
      <div className="section">
        <h2>{callsign}</h2>
        <h3>{name}</h3>
        {profile.uri?.homepage
          ? (
            <a className="homepage" href={profile.uri.homepage} target="_blank" rel="noopener">
              {profile.uri.homepage}
            </a>
          )
          : null}
      </div>
    );
  }

  private renderFrequencySections(): HTMLElement[] {
    const profile = this.pluginContext.profile.raw;
    const sections: HTMLElement[] = [];

    if (profile.output_freq > 0) {
      sections.push(this.frequencyRow(translateRepeater("siteInfo.outputFrequency", "output freq."), formatFrequencyMhz(profile.output_freq), "MHz", profile.output_freq / 1000000 + " MHz"));
    }

    if (profile.input_freq > 0) {
      sections.push(this.frequencyRow(translateRepeater("siteInfo.inputFrequency", "input freq."), formatFrequencyMhz(profile.input_freq), "MHz", profile.input_freq / 1000000 + " MHz"));
    }

    if (profile.ctcss_in > 0 || profile.ctcss_out > 0) {
      if (profile.ctcss_in > 0) {
        sections.push(this.frequencyRow(translateRepeater("siteInfo.inputCTCSS", "ctcss input"), String(profile.ctcss_in), "Hz", profile.ctcss_in + " Hz"));
      }
      if (profile.ctcss_out > 0) {
        sections.push(this.frequencyRow(translateRepeater("siteInfo.outputCTCSS", "ctcss output"), String(profile.ctcss_out), "Hz", profile.ctcss_out + " Hz"));
      }
    } else {
      sections.push(columnsRow({
        label: translateRepeater("siteInfo.CTCSS", "ctcss"),
        value: translateRepeater("siteInfo.disabled", "disabled")
      }));
    }

    if (profile.echolink_id > 0) {
      sections.push(columnsRow({
        label: translateRepeater("siteInfo.echoLinkId", "echolink node"),
        value: String(profile.echolink_id)
      }));
    }

    return sections;
  }

  private renderTransmitterSection(): HTMLElement | null {
    const profile = this.pluginContext.profile.raw;
    const txRows: HTMLElement[] = [];
    for (const txId of profile.txlist ?? []) {
      const tx = profile.tx[txId];
      if (!tx || tx.type !== "radio" || tx.name === "?") continue;

      const antenna = profile.antenna?.[tx.antenna];
      if (!antenna) continue;

      txRows.push(columnsRow({
        label: "tx " + tx.name,
        value: String(antenna.asl) + " " + translateRepeater("siteInfo.meters", "meter") + " " + translateRepeater("siteInfo.asl", "ASL"),
        title: tx.description,
        clickable: true,
        selected: this.selectedTxId === txId,
        onClick: (): void => {
          this.handleTxClick(txId, tx);
        }
      }));
    }

    return txRows.length > 0 ? <div className="section">{txRows}</div> : null;
  }

  private renderCoverageSelector(): HTMLElement | null {
    const profile = this.pluginContext.profile.raw;
    const selectedTx: TransmitterInfo | undefined = this.selectedTxId ? profile.tx?.[this.selectedTxId] : undefined;
    const selectedCoverage = selectedTx?.map?.coverage;
    if (!selectedCoverage?.set || selectedCoverage.setList.length === 0) return null;

    const select: HTMLSelectElement = (
      <select
        onChange={(event: Event): void => {
          this.selectedCoverageSetId = (event.target as HTMLSelectElement).value;
          this.applySelectedTx();
        }}
      />
    ) as HTMLSelectElement;

    for (const setId of selectedCoverage.setList) {
      const coverageSet = selectedCoverage.set[setId];
      if (!coverageSet) continue;
      const typeKey: string = "siteInfo.rx" + coverageSet.type;
      const typeLabel: string = translateRepeater(typeKey, coverageSet.type);
      const option: HTMLOptionElement = (
        <option value={setId}>
          {typeLabel + " - " + coverageSet.gaindBi + " dBi @" + coverageSet.agl + "m AGL"}
        </option>
      ) as HTMLOptionElement;
      select.appendChild(option);
    }

    if (this.selectedCoverageSetId) select.value = this.selectedCoverageSetId;
    return (
      <div className="section">
        <div className="columns">
          <div className="full">{select}</div>
        </div>
      </div>
    );
  }

  private renderSmartValuesToggle(showWhenClicked: boolean): HTMLElement {
    const toggle: HTMLElement = columnsRow({
      label: translateRepeater("siteInfo.smartValues", "Show open receiver names"),
      value: translateRepeater(
        showWhenClicked ? "siteInfo.show" : "siteInfo.hide",
        showWhenClicked ? "show" : "hide"),
      clickable: true,
      onClick: (): void => {
        this.setSmartValues(showWhenClicked);
      }
    });
    return <div className="section">{toggle}</div>;
  }

  private renderTimelineShortcuts(): HTMLElement {
    const shortcuts: HTMLElement[] = [
      ["siteInfo.playAdvance", translateRepeater("siteInfo.spacebar", "spacebar"), "advance"],
      ["siteInfo.pausePlay", "P", "pause"],
      ["siteInfo.stopBegin", "Q", "stop"],
      ["siteInfo.center", "C", "center"],
      ["siteInfo.next", "Z", "next"],
      ["siteInfo.prior", "X", "prior"],
      ["siteInfo.nextBlock", "A", "nextBlock"],
      ["siteInfo.priorBlock", "S", "priorBlock"]
    ].map(([key, shortcut, action]: string[]): HTMLElement => columnsRow({
      label: translateRepeater(key),
      value: shortcut,
      clickable: true,
      onClick: (): void => {
        dispatchRepeaterEvent(RepeaterTimelineControlEventName, {
          repeaterId: this.repeaterId,
          action: action
        });
      }
    }));

    return (
      <div className="section timeline-shortcuts">
        <div className="sectionTitle">{translateRepeater("siteInfo.timelineShortcuts", "timeline control:")}</div>
        {shortcuts}
      </div>
    );
  }

  private frequencyRow(label: string, value: string, suffix: string, title: string): HTMLElement {
    return columnsRow({
      label: label,
      value: value,
      suffix: suffix,
      title: title
    });
  }

  private refreshSmartValues(): void {
    if (!this.contentElement || !this.isPluginAttached) return;

    const container: HTMLElement | null = this.contentElement.querySelector(".smart-values");
    if (!container) return;

    const context: RepeaterMapPluginContext = this.pluginContext;
    const voterState = this.historical ? this.historicalVoterState : this.lastVoterState;
    const rxState = voterState?.rx ?? {};
    const activeReceiverId: string | null = this.historical ? this.historicalReceiverId : this.liveReceiverId;
    const rows: HTMLElement[] = [];
    const receiverIds: string[] = context.profile.raw.rxlist ?? context.info.rxlist ?? Object.keys(rxState);

    for (const receiverId of receiverIds) {
      const state = rxState[receiverId];
      if (!state) continue;

      const name: string = context.profile.raw.rx?.[receiverId]?.name ?? receiverId;
      const levelText: HTMLElement = <span className="level-value">{String(state.lvl)}</span>;

      rows.push(
        <div
          className={classNames("level-row", receiverId === activeReceiverId && "active")}
          data-receiver-id={receiverId}
        >
          <span className="level-name">{name}</span>
          {levelText}
        </div>
      );
    }

    container.replaceChildren(...rows);
  }
}

customElements.define("repeater-siteinfo-plugin", RepeaterSiteInfoPlugin);
