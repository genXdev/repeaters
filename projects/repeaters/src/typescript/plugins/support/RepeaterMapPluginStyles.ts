export const mapPluginPanelStyles: string = `
:host {
    position: absolute;
    z-index: 4000;
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
    color: var(--repeater-color-panel-text);
}

.panel {
    background-color: var(--repeater-color-panel-bg);
    border: 1px solid var(--repeater-color-panel-border);
    border-radius: 3px;
    box-shadow: 0 1px 4px var(--repeater-color-panel-shadow);
    padding: 6px 8px;
}

.panel-title {
    font-weight: bold;
    margin-bottom: 4px;
}

button {
    font-family: inherit;
    font-size: inherit;
    cursor: pointer;
}

input {
    font-family: inherit;
    font-size: inherit;
}
`;

export const siteInfoPluginStyles: string = mapPluginPanelStyles + `
:host {
    left: 8px;
    bottom: 8px;
}

.site-name {
    margin-bottom: 4px;
}

.row {
    white-space: nowrap;
}

a {
    color: var(--repeater-color-link);
}
`;

export const audioLevelsPluginStyles: string = mapPluginPanelStyles + `
:host {
    left: 8px;
    bottom: 210px;
}

.level-row {
    display: grid;
    grid-template-columns: 44px 1fr 44px;
    align-items: center;
    gap: 4px;
    margin-top: 2px;
}

.level-track {
    height: 8px;
    background-color: var(--repeater-color-panel-border);
    border-radius: 2px;
    overflow: hidden;
}

.level-bar {
    height: 100%;
    width: 0%;
    background: linear-gradient(to right, #3dd13d, #f4d03f, #e74c3c);
}
`;

export const measurePluginStyles: string = mapPluginPanelStyles + `
:host {
    left: 8px;
    top: 54px;
}
`;

export const searchPluginStyles: string = mapPluginPanelStyles + `
:host {
    left: calc(var(--repeater-site-info-width, 0em) + 0.6em);
    top: max(
        calc(25% - var(--repeater-timeline-height, 0em) / 4),
        calc(var(--repeater-map-status-top, 0.6em) + 4em)
    );
    bottom: max(
        calc(var(--repeater-timeline-height, 0em) * 1.5 + 1em),
        var(--repeater-hamnet-reserved-height, 0em)
    );
    display: flex;
    flex-direction: column;
    max-width: 240px;
}

.panel {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    min-height: 0;
    max-height: 100%;
}

.panel-title,
.search-row {
    flex: 0 0 auto;
}

.search-row {
    display: flex;
    align-items: stretch;
    gap: 4px;
}

.search-input {
    flex: 1 1 auto;
    width: 12em;
    min-width: 0;
}

:host(.site-info-mobile) .search-input {
    flex: 0 1 auto;
    width: 7em;
}

.search-button,
.close-button {
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    flex: 0 0 auto;
    width: 1.8em;
    padding: 0.25em;
    border: 1px solid var(--repeater-color-panel-border);
    border-radius: 3px;
    background-color: transparent;
    color: inherit;
    line-height: 1;
}

.close-symbol {
    display: block;
    font-size: 1.35em;
    line-height: 1;
}

.search-button:hover,
.close-button:hover {
    background-color: var(--repeater-color-panel-hover);
}

.search-icon {
    display: block;
    width: 100%;
    height: 100%;
    background-color: currentColor;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-position: center;
    mask-position: center;
    -webkit-mask-size: contain;
    mask-size: contain;
}

.results {
    flex: 0 1 auto;
    min-height: 0;
    margin-top: 4px;
    overflow-y: auto;
}

.result {
    display: block;
    width: 100%;
    text-align: left;
    border: 0;
    background: transparent;
    padding: 2px 4px;
}

.result:hover,
.result.active {
    background-color: var(--repeater-color-panel-hover);
}
`;

export const multilaterationPluginStyles: string = mapPluginPanelStyles + `
:host {
    right: 8px;
    top: 54px;
}
`;

export const stationsPluginStyles: string = mapPluginPanelStyles + `
:host {
    right: 8px;
    bottom: 8px;
    max-width: 320px;
}

.station-scroll-wrapper {
    position: relative;
    width: 300px;
    height: 2.4em;
    overflow: hidden;
}

.station-scroller {
    display: inline-block;
    white-space: nowrap;
}

.station-content {
    display: inline-flex;
    gap: 0.25em;
    padding-bottom: 0.25em;
}

.station-chip {
    flex: 0 0 auto;
    padding: 2px 6px;
    border: 1px solid var(--repeater-color-panel-border);
    border-radius: 3px;
    background-color: var(--repeater-color-panel-bg);
    cursor: pointer;
    white-space: nowrap;
}

.station-chip.qrv {
    background-color: var(--repeater-color-panel-hover);
}
`;
