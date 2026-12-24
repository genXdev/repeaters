export const repeaterDocumentStyles: string = `
:root {
    color-scheme: dark;
    --repeater-color-background: #121212;
    --repeater-color-page-gradient-top: #1a1a1a;
    --repeater-color-page-gradient-bottom: #2c2c2c;
    --repeater-color-panel-bg: rgba(33, 33, 33, 0.94);
    --repeater-color-panel-border: #424242;
    --repeater-color-panel-text: #e0e0e0;
    --repeater-color-panel-shadow: rgba(0, 0, 0, 0.6);
    --repeater-color-panel-hover: #2f2f2f;
    --repeater-color-link: #64b5f6;
    --repeater-color-text: #f5f5f5;
    --repeater-color-text-muted: rgba(255, 255, 255, 0.65);
    --repeater-color-accent: #2196f3;
    --repeater-color-active: #4caf50;
    --repeater-color-error: #cf6679;
    --repeater-color-header-top: #2b2b2b;
    --repeater-color-header-bottom: #151515;
    --repeater-color-button-hover-bg: rgba(255, 255, 255, 0.12);
    --repeater-color-button-active-bg: rgba(255, 255, 255, 0.16);
    --repeater-color-button-border-light: rgba(255, 255, 255, 0.16);
    --repeater-color-button-border-dark: rgba(0, 0, 0, 0.5);
    --repeater-color-menu-scroll-bg: rgba(255, 255, 255, 0.05);
    --repeater-color-menu-item-hover-bg: rgba(255, 255, 255, 0.1);
    --repeater-color-menu-border-light: rgba(255, 255, 255, 0.12);
    --repeater-color-menu-border-dark: rgba(0, 0, 0, 0.35);
    --repeater-color-dropdown-shadow: rgba(0, 0, 0, 0.5);
    --repeater-color-language-border: rgba(0, 0, 0, 0.5);
    --repeater-color-language-border-light: rgba(255, 255, 255, 0.12);
    --repeater-color-language-active-shadow: rgba(255, 255, 255, 0.15);
    --repeater-color-site-info-bg: #1b1b1b;
    --repeater-color-site-info-tint: rgba(27, 27, 27, 0.55);
    --repeater-color-site-info-column-bg: rgba(255, 255, 255, 0.06);
    --repeater-color-site-info-column-hover: rgba(255, 255, 255, 0.13);
    --repeater-color-site-info-column-selected: rgba(255, 255, 255, 0.18);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.16);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.5);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.8);
    --repeater-color-input-bg: #2a2a2a;
    --repeater-color-input-text: #f5f5f5;
    --repeater-color-input-border: #555555;
    --repeater-color-stations-bg: #212121;
    --repeater-color-stations-text: #f5f5f5;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.12);
    --repeater-color-stations-border-dark: rgba(0, 0, 0, 0.5);
    --repeater-color-stations-active-bg: #b00020;
    --repeater-color-stations-icon-bg: rgba(0, 0, 0, 0.4);
    --repeater-color-stations-label-shadow: rgba(0, 0, 0, 0.65);
    --repeater-color-stations-track-qrv: #ff5252;
    --repeater-color-stations-track: #81c784;
    --repeater-color-timeline-bg: #212121;
    --repeater-color-timeline-panel-border: rgba(255, 255, 255, 0.08);
    --repeater-color-timeline-panel-shadow: rgba(0, 0, 0, 0.45);
    --repeater-color-timeline-waveform-ink: #f5f5f5;
    --repeater-color-timeline-waveform-receiver-light: #60cf8c;
    --repeater-color-timeline-waveform-receiver-dark: #24a88a;
    --repeater-color-timeline-waveform-echolink-light: #c860cf;
    --repeater-color-timeline-waveform-echolink-dark: #a324a8;
    --repeater-color-timeline-waveform-pending: #888888;
    --repeater-color-timeline-waveform-cursor: #fb8c00;
    --repeater-color-audio-levels-bg: #212121;
    --repeater-color-audio-levels-text: #f5f5f5;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.1);
    --repeater-color-audio-levels-border: rgba(255, 255, 255, 0.28);
    --repeater-color-audio-levels-scale: #bdbdbd;
    --repeater-color-audio-levels-tick: rgba(189, 189, 189, 0.7);
    --repeater-color-measure-bg: #212121;
    --repeater-color-measure-border: #2196f3;
    --repeater-color-measure-text: #e0e0e0;
    --repeater-color-map-loading: #64b5f6;
    --repeater-color-multilateration-circle: #ff0000;
    --repeater-color-map-background: #1e1e1e;
    --repeater-color-map-error-bg: rgba(33, 33, 33, 0.94);
    --repeater-color-map-error-border: #cf6679;
    --repeater-color-map-error-text: #cf6679;
    --repeater-color-status-bg: rgba(33, 33, 33, 0.92);
    --repeater-color-status-border: #424242;
    --repeater-color-status-text: #e0e0e0;
    --repeater-color-status-updating-accent: #64b5f6;
    --repeater-color-status-offline-accent: #ffb74d;
    --repeater-color-sql-active: #b00020;
    --repeater-color-sql-open: #1867c0;
    --repeater-color-sql-off: #9e9e9e;
    --repeater-color-sql-unknown: #9e9e9e;
    --repeater-font-family: "Segoe UI", Frutiger, "Frutiger Linotype", "Helvetica", sans-serif;
    --repeater-font-size: 1em;
    --repeater-spacing: 0.5em;
}

:root[data-repeater-theme="pc7x-blue"] {
    color-scheme: light;
    --repeater-color-background: #c0d9ef;
    --repeater-color-page-gradient-top: #cbcbcb;
    --repeater-color-page-gradient-bottom: #ffffff;
    --repeater-color-panel-bg: rgba(245, 246, 247, 0.94);
    --repeater-color-panel-border: #c4d0dc;
    --repeater-color-panel-text: #1a1a1a;
    --repeater-color-panel-shadow: rgba(0, 0, 0, 0.35);
    --repeater-color-panel-hover: #dce8f5;
    --repeater-color-link: #155ea8;
    --repeater-color-text: #ffffff;
    --repeater-color-text-muted: rgba(255, 255, 255, 0.7);
    --repeater-color-accent: #4fc3f7;
    --repeater-color-active: #7cff6b;
    --repeater-color-error: #ff5252;
    --repeater-color-header-top: #155ea8;
    --repeater-color-header-bottom: #004489;
    --repeater-color-button-hover-bg: rgba(255, 255, 255, 0.2);
    --repeater-color-button-active-bg: rgba(255, 255, 255, 0.2);
    --repeater-color-button-border-light: rgba(255, 255, 255, 0.4);
    --repeater-color-button-border-dark: rgba(0, 0, 0, 0.4);
    --repeater-color-menu-scroll-bg: rgba(255, 255, 255, 0.2);
    --repeater-color-menu-item-hover-bg: rgba(255, 255, 255, 0.2);
    --repeater-color-menu-border-light: rgba(255, 255, 255, 0.2);
    --repeater-color-menu-border-dark: rgba(0, 0, 0, 0.2);
    --repeater-color-dropdown-shadow: rgba(0, 0, 0, 0.1);
    --repeater-color-language-border: rgba(0, 0, 0, 0.3);
    --repeater-color-language-border-light: rgba(255, 255, 255, 0.1);
    --repeater-color-language-active-shadow: rgba(255, 255, 255, 0.5);
    --repeater-color-site-info-bg: #DCDCDF;
    --repeater-color-site-info-tint: rgba(220, 220, 223, 0.23);
    --repeater-color-site-info-column-bg: rgba(0, 0, 0, 0.15);
    --repeater-color-site-info-column-hover: rgba(0, 0, 0, 0.35);
    --repeater-color-site-info-column-selected: rgba(0, 0, 0, 0.35);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.4);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.4);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.7);
    --repeater-color-input-bg: #ffffff;
    --repeater-color-input-text: #000000;
    --repeater-color-input-border: #9A9A9A;
    --repeater-color-stations-bg: #367BC1;
    --repeater-color-stations-text: #ffffff;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.1);
    --repeater-color-stations-border-dark: rgba(0, 0, 0, 0.5);
    --repeater-color-stations-active-bg: #ff0000;
    --repeater-color-stations-icon-bg: rgba(0, 0, 0, 0.25);
    --repeater-color-stations-label-shadow: rgba(0, 0, 0, 0.25);
    --repeater-color-stations-track-qrv: #FF0000;
    --repeater-color-stations-track: #85C78A;
    --repeater-color-timeline-bg: rgba(21, 94, 168, 1);
    --repeater-color-timeline-panel-border: rgba(255, 255, 255, 0.2);
    --repeater-color-timeline-panel-shadow: rgba(0, 0, 0, 0.25);
    --repeater-color-timeline-waveform-ink: #ffffff;
    --repeater-color-timeline-waveform-cursor: #ff0000;
    --repeater-color-audio-levels-bg: rgb(15, 55, 95);
    --repeater-color-audio-levels-text: #ffffff;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.12);
    --repeater-color-audio-levels-border: rgba(196, 214, 233, 0.55);
    --repeater-color-audio-levels-scale: #C4D6E9;
    --repeater-color-audio-levels-tick: rgba(196, 214, 233, 0.7);
    --repeater-color-measure-bg: #ffffff;
    --repeater-color-measure-border: #4d90fe;
    --repeater-color-measure-text: rgb(8, 8, 42);
    --repeater-color-map-loading: #145DA7;
    --repeater-color-multilateration-circle: #ff0000;
    --repeater-color-map-background: #e8f1e0;
    --repeater-color-map-error-bg: rgba(255, 255, 255, 0.94);
    --repeater-color-map-error-border: #c0392b;
    --repeater-color-map-error-text: #c0392b;
    --repeater-color-status-bg: rgba(21, 94, 168, 0.94);
    --repeater-color-status-border: rgba(255, 255, 255, 0.45);
    --repeater-color-status-text: #ffffff;
    --repeater-color-status-updating-accent: #bbdefb;
    --repeater-color-status-offline-accent: #ffe082;
    --repeater-color-sql-active: #00e000;
    --repeater-color-sql-open: #ffc400;
    --repeater-color-sql-off: #555555;
    --repeater-color-sql-unknown: #9a9a9a;
}

html,
body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    color: var(--repeater-color-text);
    font-family: var(--repeater-font-family);
    line-height: 1;
    overflow: hidden;
    -webkit-user-select: none;
    -ms-user-select: none;
    -moz-user-select: none;
    user-select: none;
    cursor: default;
    touch-action: manipulation;
    overscroll-behavior: none;
    background: linear-gradient(to bottom, var(--repeater-color-page-gradient-top) 0%, var(--repeater-color-page-gradient-bottom) 100%);
    background-attachment: fixed;
}

#dynamic {
    width: 100%;
    height: 100%;
}

input,
textarea {
    -webkit-user-select: auto;
    user-select: auto;
    cursor: text;
}

repeater-app {
    display: block;
    position: fixed;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    overflow: hidden;
    background-color: var(--repeater-color-background);
    color: var(--repeater-color-text);
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
}
`;

export const repeaterAppStyles: string = `
:host {
    display: block;
    position: fixed;
    left: 0;
    top: 0;
    right: 0;
    bottom: 0;
    overflow: hidden;
    background-color: var(--repeater-color-background);
    color: var(--repeater-color-text);
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
}

.shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
}

.view {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
    position: relative;
    padding: 0;
}

repeater-map-view {
    display: block;
    width: 100%;
    height: 100%;
}

.error {
    padding: var(--repeater-spacing);
    color: var(--repeater-color-error);
}
`;

export const repeaterMenuStyles: string = `
:host {
    display: block;
    position: relative;
    z-index: 7000;
    height: 3em;
    min-height: 3em;
    max-height: 3em;
    font-family: var(--repeater-font-family);
    font-size: var(--repeater-font-size);
}

.header {
    display: flex;
    align-items: stretch;
    height: 3em;
    box-sizing: border-box;
    background: linear-gradient(to bottom, var(--repeater-color-header-top) 0%, var(--repeater-color-header-bottom) 100%);
}

.header-menu-button {
    height: 3em;
    width: 3em;
    padding: 0.3em;
    border: solid transparent 0.1em;
    box-sizing: border-box;
    background-color: transparent;
    cursor: pointer;
    transition: 0.2s ease-in-out;
}

.header-menu-button:hover {
    border-left-color: var(--repeater-color-button-border-light);
    border-right-color: var(--repeater-color-button-border-dark);
    border-top-color: var(--repeater-color-button-border-light);
    border-bottom-color: var(--repeater-color-button-border-dark);
    background-color: var(--repeater-color-button-hover-bg);
}

.header-menu-button.active {
    border-left-color: var(--repeater-color-button-border-light);
    border-right-color: var(--repeater-color-button-border-dark);
    border-top-color: var(--repeater-color-button-border-light);
    border-bottom-color: transparent;
    background-color: var(--repeater-color-button-active-bg);
    box-shadow: 0 0 1em 0 var(--repeater-color-language-active-shadow);
}

.header-icon {
    width: 2.4em;
    height: 2.4em;
    object-fit: contain;
    display: block;
    margin: auto;
}

.header-spacer {
    flex: 1 1 auto;
}

.header-title {
    display: flex;
    align-items: center;
    min-width: 0;
    overflow: hidden;
    color: var(--repeater-color-text);
    font-size: 1.6em;
    letter-spacing: 0.02em;
    white-space: nowrap;
    padding-right: 0.4em;
}

.header-title-text {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@media (orientation: portrait) {
    .header-title {
        font-size: 1em;
        padding-right: 0.2em;
    }
}

.language-bar {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.3em;
    padding-right: 0.4em;
}

.language-button {
    width: 2.4em;
    height: 1.8em;
    padding: 0.1em;
    border: 2px solid var(--repeater-color-language-border);
    border-top-color: var(--repeater-color-language-border-light);
    border-left-color: var(--repeater-color-language-border-light);
    box-sizing: border-box;
    background: transparent;
    cursor: pointer;
}

.language-button img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
}

.language-button.active {
    border-left-color: var(--repeater-color-language-border);
    border-top-color: var(--repeater-color-language-border);
    border-bottom-color: var(--repeater-color-language-border-light);
    border-right-color: var(--repeater-color-language-border-light);
    box-shadow: 0 0 1em 0 var(--repeater-color-language-active-shadow);
}

.menu-dropdown {
    position: absolute;
    top: 3em;
    left: 0;
    width: 25em;
    background: linear-gradient(to bottom, var(--repeater-color-header-top) 0%, var(--repeater-color-header-bottom) 100%);
    border-bottom-left-radius: 0.5em;
    border-bottom-right-radius: 0.5em;
    box-shadow: 0.3em 0.3em 0.3em var(--repeater-color-dropdown-shadow);
    overflow: hidden;
    z-index: 6000;
}

.menu-scrollbox {
    overflow: auto;
    overflow-x: hidden;
    width: 100%;
    max-height: 25em;
    background: var(--repeater-color-menu-scroll-bg);
}

.menu-item {
    display: flex;
    align-items: center;
    height: 3em;
    width: 100%;
    padding: 0.2em;
    box-sizing: border-box;
    border: solid transparent 0.1em;
    border-left-color: var(--repeater-color-menu-border-light);
    border-right-color: var(--repeater-color-menu-border-dark);
    border-top-color: var(--repeater-color-menu-border-light);
    border-bottom-color: var(--repeater-color-menu-border-dark);
    background-color: transparent;
    color: var(--repeater-color-text);
    font-family: inherit;
    font-size: inherit;
    text-align: left;
    cursor: pointer;
    transition: 0.2s ease-in-out;
}

.menu-item:hover {
    background-color: var(--repeater-color-menu-item-hover-bg);
}

.menuitem-icon {
    width: 2.4em;
    height: 2.4em;
    object-fit: contain;
    flex: 0 0 auto;
    margin-right: 0.6em;
}

.menuitem-title {
    flex: 1 1 auto;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 1em;
}

.menuitem-check {
    width: 1.4em;
    height: 1.4em;
    object-fit: contain;
    flex: 0 0 auto;
    margin-right: 0.6em;
}
`;

