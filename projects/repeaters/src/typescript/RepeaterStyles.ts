export const repeaterDocumentStyles: string = `
:root {
    color-scheme: dark;
    --repeater-color-curacao-background: #202020;
    --repeater-color-curacao-foreground: #eeeeee;
    --repeater-color-curacao-border: #555555;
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
    --repeater-color-site-info-bg-top: #3c4045;
    --repeater-color-site-info-bg-bottom: #191b1e;
    --repeater-color-site-info-tint: rgba(27, 27, 27, 0.55);
    --repeater-color-site-info-receiver-list-text-shadow: rgba(0, 0, 0, 0.95);
    --repeater-color-site-info-receiver-list-text: #ffffff;
    --repeater-color-site-info-column-bg: rgba(255, 255, 255, 0.06);
    --repeater-color-site-info-column-hover: rgba(255, 255, 255, 0.13);
    --repeater-color-site-info-column-selected: rgba(255, 255, 255, 0.18);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.16);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.5);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.8);
    --repeater-color-input-bg: #2a2a2a;
    --repeater-color-input-text: #f5f5f5;
    --repeater-color-input-border: #555555;
    --repeater-color-stations-icon-color: #ffffff;
    --repeater-color-stations-text: #f5f5f5;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.12);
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
    --repeater-color-rx-circle: #ffffff;
    --repeater-color-multilateration-circle: #9575cd;
    --repeater-color-map-background: #1e1e1e;
    --repeater-color-map-button-bg: rgba(60, 66, 85, 0.8);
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
    --repeater-color-curacao-background: #0e3f71;
    --repeater-color-curacao-foreground: #ffffff;
    --repeater-color-curacao-border: #155ea8;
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
    --repeater-color-site-info-bg-top: #87ceeb;
    --repeater-color-site-info-bg-bottom: #5f90a5;
    --repeater-color-site-info-tint: rgba(220, 220, 223, 0.23);
    --repeater-color-site-info-receiver-list-text-shadow: rgba(0, 0, 0, 0.95);
    --repeater-color-site-info-receiver-list-text: #ffffff;
    --repeater-color-site-info-column-bg: rgba(0, 0, 0, 0.15);
    --repeater-color-site-info-column-hover: rgba(0, 0, 0, 0.35);
    --repeater-color-site-info-column-selected: rgba(0, 0, 0, 0.35);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.4);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.4);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.7);
    --repeater-color-input-bg: #ffffff;
    --repeater-color-input-text: #000000;
    --repeater-color-input-border: #9A9A9A;
    --repeater-color-stations-icon-color: #ffffff;
    --repeater-color-stations-text: #ffffff;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.1);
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
    --repeater-color-audio-levels-bg: rgba(21, 94, 168, 1);
    --repeater-color-audio-levels-text: #ffffff;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.12);
    --repeater-color-audio-levels-border: rgba(196, 214, 233, 0.55);
    --repeater-color-audio-levels-scale: #C4D6E9;
    --repeater-color-audio-levels-tick: rgba(196, 214, 233, 0.7);
    --repeater-color-measure-bg: #ffffff;
    --repeater-color-measure-border: #4d90fe;
    --repeater-color-measure-text: rgb(8, 8, 42);
    --repeater-color-map-loading: #145DA7;
    --repeater-color-rx-circle: #ffffff;
    --repeater-color-multilateration-circle: #9575cd;
    --repeater-color-map-background: #e8f1e0;
    --repeater-color-map-button-bg: rgba(87, 116, 180, 0.75);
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

:root[data-repeater-theme="positron"] {
    color-scheme: light;
    --repeater-color-curacao-background: #f2f2f2;
    --repeater-color-curacao-foreground: #444444;
    --repeater-color-curacao-border: #aaaaaa;
    --repeater-color-background: #f2f3f0;
    --repeater-color-page-gradient-top: #eef0ec;
    --repeater-color-page-gradient-bottom: #ffffff;
    --repeater-color-panel-bg: rgba(250, 251, 249, 0.95);
    --repeater-color-panel-border: #cfd4d0;
    --repeater-color-panel-text: #1f2426;
    --repeater-color-panel-shadow: rgba(0, 0, 0, 0.25);
    --repeater-color-panel-hover: #e6e9e5;
    --repeater-color-link: #3b6b85;
    --repeater-color-text: #ffffff;
    --repeater-color-text-muted: rgba(255, 255, 255, 0.7);
    --repeater-color-accent: #7c99ab;
    --repeater-color-active: #2e7d32;
    --repeater-color-error: #c62828;
    --repeater-color-header-top: #6f7c86;
    --repeater-color-header-bottom: #47535c;
    --repeater-color-button-hover-bg: rgba(255, 255, 255, 0.18);
    --repeater-color-button-active-bg: rgba(255, 255, 255, 0.22);
    --repeater-color-button-border-light: rgba(255, 255, 255, 0.35);
    --repeater-color-button-border-dark: rgba(0, 0, 0, 0.35);
    --repeater-color-menu-scroll-bg: rgba(255, 255, 255, 0.08);
    --repeater-color-menu-item-hover-bg: rgba(255, 255, 255, 0.15);
    --repeater-color-menu-border-light: rgba(255, 255, 255, 0.2);
    --repeater-color-menu-border-dark: rgba(0, 0, 0, 0.25);
    --repeater-color-dropdown-shadow: rgba(0, 0, 0, 0.35);
    --repeater-color-language-border: rgba(0, 0, 0, 0.35);
    --repeater-color-language-border-light: rgba(255, 255, 255, 0.15);
    --repeater-color-language-active-shadow: rgba(255, 255, 255, 0.25);
    --repeater-color-site-info-bg-top: #5f6f7b;
    --repeater-color-site-info-bg-bottom: #3a4650;
    --repeater-color-site-info-tint: rgba(71, 83, 92, 0.35);
    --repeater-color-site-info-receiver-list-text-shadow: rgba(0, 0, 0, 0.95);
    --repeater-color-site-info-receiver-list-text: #ffffff;
    --repeater-color-site-info-column-bg: rgba(255, 255, 255, 0.12);
    --repeater-color-site-info-column-hover: rgba(255, 255, 255, 0.2);
    --repeater-color-site-info-column-selected: rgba(255, 255, 255, 0.26);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.3);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.35);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.65);
    --repeater-color-input-bg: #ffffff;
    --repeater-color-input-text: #1f2426;
    --repeater-color-input-border: #b8bfba;
    --repeater-color-stations-icon-color: #0d47a1;
    --repeater-color-stations-text: #ffffff;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.15);
    --repeater-color-stations-active-bg: #b00020;
    --repeater-color-stations-icon-bg: transparent;
    --repeater-color-stations-label-shadow: rgba(0, 0, 0, 0.55);
    --repeater-color-stations-track-qrv: #ff5252;
    --repeater-color-stations-track: #81c784;
    --repeater-color-timeline-bg: #47535c;
    --repeater-color-timeline-panel-border: rgba(255, 255, 255, 0.15);
    --repeater-color-timeline-panel-shadow: rgba(0, 0, 0, 0.3);
    --repeater-color-timeline-waveform-ink: #ffffff;
    --repeater-color-timeline-waveform-receiver-light: #60cf8c;
    --repeater-color-timeline-waveform-receiver-dark: #24a88a;
    --repeater-color-timeline-waveform-echolink-light: #c860cf;
    --repeater-color-timeline-waveform-echolink-dark: #a324a8;
    --repeater-color-timeline-waveform-pending: #cfd4d0;
    --repeater-color-timeline-waveform-cursor: #fb8c00;
    --repeater-color-audio-levels-bg: #47535c;
    --repeater-color-audio-levels-text: #ffffff;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.14);
    --repeater-color-audio-levels-border: rgba(255, 255, 255, 0.45);
    --repeater-color-audio-levels-scale: #dfe4e0;
    --repeater-color-audio-levels-tick: rgba(223, 228, 224, 0.7);
    --repeater-color-measure-bg: rgba(250, 251, 249, 0.95);
    --repeater-color-measure-border: #6f7c86;
    --repeater-color-measure-text: #1f2426;
    --repeater-color-map-loading: #7c99ab;
    --repeater-color-rx-circle: #000000;
    --repeater-color-multilateration-circle: #5e35b1;
    --repeater-color-map-background: #f2f3f0;
    --repeater-color-map-button-bg: rgba(43, 55, 65, 0.75);
    --repeater-color-map-error-bg: rgba(250, 251, 249, 0.95);
    --repeater-color-map-error-border: #c62828;
    --repeater-color-map-error-text: #c62828;
    --repeater-color-status-bg: rgba(71, 83, 92, 0.94);
    --repeater-color-status-border: rgba(255, 255, 255, 0.45);
    --repeater-color-status-text: #ffffff;
    --repeater-color-status-updating-accent: #d7e8f2;
    --repeater-color-status-offline-accent: #ffe082;
    --repeater-color-sql-active: #b00020;
    --repeater-color-sql-open: #1867c0;
    --repeater-color-sql-off: #9e9e9e;
    --repeater-color-sql-unknown: #9e9e9e;
}

:root[data-repeater-theme="bright"] {
    color-scheme: light;
    --repeater-color-curacao-background: #f8f4f0;
    --repeater-color-curacao-foreground: #38434c;
    --repeater-color-curacao-border: #9ba9b5;
    --repeater-color-background: #f8f4f0;
    --repeater-color-page-gradient-top: #fbf8f5;
    --repeater-color-page-gradient-bottom: #ffffff;
    --repeater-color-panel-bg: rgba(253, 250, 247, 0.95);
    --repeater-color-panel-border: #e0d3c4;
    --repeater-color-panel-text: #30261c;
    --repeater-color-panel-shadow: rgba(60, 35, 10, 0.28);
    --repeater-color-panel-hover: #f3e8db;
    --repeater-color-link: #8a5525;
    --repeater-color-text: #ffffff;
    --repeater-color-text-muted: rgba(255, 255, 255, 0.72);
    --repeater-color-accent: #d98c3f;
    --repeater-color-active: #2e7d32;
    --repeater-color-error: #c62828;
    --repeater-color-header-top: #b8722f;
    --repeater-color-header-bottom: #7a4518;
    --repeater-color-button-hover-bg: rgba(255, 255, 255, 0.18);
    --repeater-color-button-active-bg: rgba(255, 255, 255, 0.22);
    --repeater-color-button-border-light: rgba(255, 255, 255, 0.35);
    --repeater-color-button-border-dark: rgba(0, 0, 0, 0.35);
    --repeater-color-menu-scroll-bg: rgba(255, 255, 255, 0.08);
    --repeater-color-menu-item-hover-bg: rgba(255, 255, 255, 0.15);
    --repeater-color-menu-border-light: rgba(255, 255, 255, 0.2);
    --repeater-color-menu-border-dark: rgba(0, 0, 0, 0.25);
    --repeater-color-dropdown-shadow: rgba(0, 0, 0, 0.35);
    --repeater-color-language-border: rgba(0, 0, 0, 0.35);
    --repeater-color-language-border-light: rgba(255, 255, 255, 0.15);
    --repeater-color-language-active-shadow: rgba(255, 255, 255, 0.25);
    --repeater-color-site-info-bg-top: #995c22;
    --repeater-color-site-info-bg-bottom: #5d3110;
    --repeater-color-site-info-tint: rgba(122, 69, 24, 0.35);
    --repeater-color-site-info-receiver-list-text-shadow: rgba(0, 0, 0, 0.95);
    --repeater-color-site-info-receiver-list-text: #ffffff;
    --repeater-color-site-info-column-bg: rgba(255, 255, 255, 0.12);
    --repeater-color-site-info-column-hover: rgba(255, 255, 255, 0.2);
    --repeater-color-site-info-column-selected: rgba(255, 255, 255, 0.26);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.3);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.35);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.7);
    --repeater-color-input-bg: #ffffff;
    --repeater-color-input-text: #30261c;
    --repeater-color-input-border: #cbb8a4;
    --repeater-color-stations-icon-color: #0d47a1;
    --repeater-color-stations-text: #ffffff;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.15);
    --repeater-color-stations-active-bg: #b00020;
    --repeater-color-stations-icon-bg: transparent;
    --repeater-color-stations-label-shadow: rgba(0, 0, 0, 0.55);
    --repeater-color-stations-track-qrv: #ff5252;
    --repeater-color-stations-track: #81c784;
    --repeater-color-timeline-bg: #7a4518;
    --repeater-color-timeline-panel-border: rgba(255, 255, 255, 0.15);
    --repeater-color-timeline-panel-shadow: rgba(0, 0, 0, 0.3);
    --repeater-color-timeline-waveform-ink: #ffffff;
    --repeater-color-timeline-waveform-receiver-light: #60cf8c;
    --repeater-color-timeline-waveform-receiver-dark: #24a88a;
    --repeater-color-timeline-waveform-echolink-light: #c860cf;
    --repeater-color-timeline-waveform-echolink-dark: #a324a8;
    --repeater-color-timeline-waveform-pending: #ecdcc8;
    --repeater-color-timeline-waveform-cursor: #fb8c00;
    --repeater-color-audio-levels-bg: #7a4518;
    --repeater-color-audio-levels-text: #ffffff;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.14);
    --repeater-color-audio-levels-border: rgba(255, 255, 255, 0.45);
    --repeater-color-audio-levels-scale: #f1e3d3;
    --repeater-color-audio-levels-tick: rgba(241, 227, 211, 0.7);
    --repeater-color-measure-bg: rgba(253, 250, 247, 0.95);
    --repeater-color-measure-border: #b8722f;
    --repeater-color-measure-text: #30261c;
    --repeater-color-map-loading: #b8722f;
    --repeater-color-rx-circle: #000000;
    --repeater-color-multilateration-circle: #5e35b1;
    --repeater-color-map-background: #f8f4f0;
    --repeater-color-map-button-bg: rgba(92, 48, 12, 0.75);
    --repeater-color-map-error-bg: rgba(253, 250, 247, 0.95);
    --repeater-color-map-error-border: #c62828;
    --repeater-color-map-error-text: #c62828;
    --repeater-color-status-bg: rgba(122, 69, 24, 0.94);
    --repeater-color-status-border: rgba(255, 255, 255, 0.45);
    --repeater-color-status-text: #ffffff;
    --repeater-color-status-updating-accent: #f5dcb8;
    --repeater-color-status-offline-accent: #ffe082;
    --repeater-color-sql-active: #b00020;
    --repeater-color-sql-open: #1867c0;
    --repeater-color-sql-off: #9e9e9e;
    --repeater-color-sql-unknown: #9e9e9e;
}

:root[data-repeater-theme="liberty"] {
    color-scheme: light;
    --repeater-color-curacao-background: #f6f3eb;
    --repeater-color-curacao-foreground: #3b4945;
    --repeater-color-curacao-border: #98aaa1;
    --repeater-color-background: #f8f4f0;
    --repeater-color-page-gradient-top: #fbfbf7;
    --repeater-color-page-gradient-bottom: #ffffff;
    --repeater-color-panel-bg: rgba(248, 249, 244, 0.95);
    --repeater-color-panel-border: #cdd5c8;
    --repeater-color-panel-text: #253029;
    --repeater-color-panel-shadow: rgba(0, 0, 0, 0.25);
    --repeater-color-panel-hover: #e7efe2;
    --repeater-color-link: #2f6b8f;
    --repeater-color-text: #ffffff;
    --repeater-color-text-muted: rgba(255, 255, 255, 0.72);
    --repeater-color-accent: #4f86b3;
    --repeater-color-active: #2e7d32;
    --repeater-color-error: #c62828;
    --repeater-color-header-top: #3d7bb5;
    --repeater-color-header-bottom: #224e7a;
    --repeater-color-button-hover-bg: rgba(255, 255, 255, 0.18);
    --repeater-color-button-active-bg: rgba(255, 255, 255, 0.22);
    --repeater-color-button-border-light: rgba(255, 255, 255, 0.35);
    --repeater-color-button-border-dark: rgba(0, 0, 0, 0.35);
    --repeater-color-menu-scroll-bg: rgba(255, 255, 255, 0.08);
    --repeater-color-menu-item-hover-bg: rgba(255, 255, 255, 0.15);
    --repeater-color-menu-border-light: rgba(255, 255, 255, 0.2);
    --repeater-color-menu-border-dark: rgba(0, 0, 0, 0.25);
    --repeater-color-dropdown-shadow: rgba(0, 0, 0, 0.35);
    --repeater-color-language-border: rgba(0, 0, 0, 0.35);
    --repeater-color-language-border-light: rgba(255, 255, 255, 0.15);
    --repeater-color-language-active-shadow: rgba(255, 255, 255, 0.25);
    --repeater-color-site-info-bg-top: #3a73a5;
    --repeater-color-site-info-bg-bottom: #1b3f66;
    --repeater-color-site-info-tint: rgba(34, 78, 122, 0.35);
    --repeater-color-site-info-receiver-list-text-shadow: rgba(0, 0, 0, 0.95);
    --repeater-color-site-info-receiver-list-text: #ffffff;
    --repeater-color-site-info-column-bg: rgba(255, 255, 255, 0.12);
    --repeater-color-site-info-column-hover: rgba(255, 255, 255, 0.2);
    --repeater-color-site-info-column-selected: rgba(255, 255, 255, 0.26);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.3);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.35);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.7);
    --repeater-color-input-bg: #ffffff;
    --repeater-color-input-text: #253029;
    --repeater-color-input-border: #b9c4b4;
    --repeater-color-stations-icon-color: #0d47a1;
    --repeater-color-stations-text: #ffffff;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.15);
    --repeater-color-stations-active-bg: #b00020;
    --repeater-color-stations-icon-bg: transparent;
    --repeater-color-stations-label-shadow: rgba(0, 0, 0, 0.55);
    --repeater-color-stations-track-qrv: #ff5252;
    --repeater-color-stations-track: #81c784;
    --repeater-color-timeline-bg: #224e7a;
    --repeater-color-timeline-panel-border: rgba(255, 255, 255, 0.15);
    --repeater-color-timeline-panel-shadow: rgba(0, 0, 0, 0.3);
    --repeater-color-timeline-waveform-ink: #ffffff;
    --repeater-color-timeline-waveform-receiver-light: #60cf8c;
    --repeater-color-timeline-waveform-receiver-dark: #24a88a;
    --repeater-color-timeline-waveform-echolink-light: #c860cf;
    --repeater-color-timeline-waveform-echolink-dark: #a324a8;
    --repeater-color-timeline-waveform-pending: #cbd5c8;
    --repeater-color-timeline-waveform-cursor: #fb8c00;
    --repeater-color-audio-levels-bg: #224e7a;
    --repeater-color-audio-levels-text: #ffffff;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.14);
    --repeater-color-audio-levels-border: rgba(255, 255, 255, 0.45);
    --repeater-color-audio-levels-scale: #dce8f2;
    --repeater-color-audio-levels-tick: rgba(220, 232, 242, 0.7);
    --repeater-color-measure-bg: rgba(248, 249, 244, 0.95);
    --repeater-color-measure-border: #3d7bb5;
    --repeater-color-measure-text: #253029;
    --repeater-color-map-loading: #3d7bb5;
    --repeater-color-rx-circle: #000000;
    --repeater-color-multilateration-circle: #5e35b1;
    --repeater-color-map-background: #f8f4f0;
    --repeater-color-map-button-bg: rgba(23, 58, 97, 0.75);
    --repeater-color-map-error-bg: rgba(248, 249, 244, 0.95);
    --repeater-color-map-error-border: #c62828;
    --repeater-color-map-error-text: #c62828;
    --repeater-color-status-bg: rgba(34, 78, 122, 0.94);
    --repeater-color-status-border: rgba(255, 255, 255, 0.45);
    --repeater-color-status-text: #ffffff;
    --repeater-color-status-updating-accent: #d7e8f2;
    --repeater-color-status-offline-accent: #ffe082;
    --repeater-color-sql-active: #b00020;
    --repeater-color-sql-open: #1867c0;
    --repeater-color-sql-off: #9e9e9e;
    --repeater-color-sql-unknown: #9e9e9e;
}

:root[data-repeater-theme="fiord"] {
    color-scheme: dark;
    --repeater-color-curacao-background: #263746;
    --repeater-color-curacao-foreground: #e3edf2;
    --repeater-color-curacao-border: #526b7a;
    --repeater-color-background: #263746;
    --repeater-color-page-gradient-top: #2c4053;
    --repeater-color-page-gradient-bottom: #1d2b38;
    --repeater-color-panel-bg: rgba(38, 55, 70, 0.95);
    --repeater-color-panel-border: #526b7a;
    --repeater-color-panel-text: #e3edf2;
    --repeater-color-panel-shadow: rgba(0, 0, 0, 0.55);
    --repeater-color-panel-hover: #3b4f61;
    --repeater-color-link: #9cc2e8;
    --repeater-color-text: #e3edf2;
    --repeater-color-text-muted: rgba(227, 237, 242, 0.7);
    --repeater-color-accent: #7fb3d5;
    --repeater-color-active: #7bc67e;
    --repeater-color-error: #ef7a85;
    --repeater-color-header-top: #3f566c;
    --repeater-color-header-bottom: #263746;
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
    --repeater-color-site-info-bg-top: #3d5670;
    --repeater-color-site-info-bg-bottom: #1e2c3a;
    --repeater-color-site-info-tint: rgba(38, 55, 70, 0.5);
    --repeater-color-site-info-receiver-list-text-shadow: rgba(0, 0, 0, 0.95);
    --repeater-color-site-info-receiver-list-text: #ffffff;
    --repeater-color-site-info-column-bg: rgba(255, 255, 255, 0.06);
    --repeater-color-site-info-column-hover: rgba(255, 255, 255, 0.13);
    --repeater-color-site-info-column-selected: rgba(255, 255, 255, 0.18);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.16);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.5);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.8);
    --repeater-color-input-bg: #2f4255;
    --repeater-color-input-text: #e3edf2;
    --repeater-color-input-border: #526b7a;
    --repeater-color-stations-icon-color: #ffffff;
    --repeater-color-stations-text: #e3edf2;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.12);
    --repeater-color-stations-active-bg: #b00020;
    --repeater-color-stations-icon-bg: rgba(0, 0, 0, 0.4);
    --repeater-color-stations-label-shadow: rgba(0, 0, 0, 0.65);
    --repeater-color-stations-track-qrv: #ff5252;
    --repeater-color-stations-track: #81c784;
    --repeater-color-timeline-bg: #263746;
    --repeater-color-timeline-panel-border: rgba(255, 255, 255, 0.1);
    --repeater-color-timeline-panel-shadow: rgba(0, 0, 0, 0.45);
    --repeater-color-timeline-waveform-ink: #e3edf2;
    --repeater-color-timeline-waveform-receiver-light: #60cf8c;
    --repeater-color-timeline-waveform-receiver-dark: #24a88a;
    --repeater-color-timeline-waveform-echolink-light: #c860cf;
    --repeater-color-timeline-waveform-echolink-dark: #a324a8;
    --repeater-color-timeline-waveform-pending: #8895a5;
    --repeater-color-timeline-waveform-cursor: #fb8c00;
    --repeater-color-audio-levels-bg: #263746;
    --repeater-color-audio-levels-text: #e3edf2;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.12);
    --repeater-color-audio-levels-border: rgba(227, 237, 242, 0.45);
    --repeater-color-audio-levels-scale: #c4d6e9;
    --repeater-color-audio-levels-tick: rgba(196, 214, 233, 0.7);
    --repeater-color-measure-bg: rgba(38, 55, 70, 0.95);
    --repeater-color-measure-border: #7fb3d5;
    --repeater-color-measure-text: #e3edf2;
    --repeater-color-map-loading: #7fb3d5;
    --repeater-color-rx-circle: #ffffff;
    --repeater-color-multilateration-circle: #9575cd;
    --repeater-color-map-background: #45516e;
    --repeater-color-map-button-bg: rgba(28, 43, 58, 0.55);
    --repeater-color-map-error-bg: rgba(38, 55, 70, 0.95);
    --repeater-color-map-error-border: #ef7a85;
    --repeater-color-map-error-text: #ef7a85;
    --repeater-color-status-bg: rgba(38, 55, 70, 0.94);
    --repeater-color-status-border: rgba(227, 237, 242, 0.45);
    --repeater-color-status-text: #e3edf2;
    --repeater-color-status-updating-accent: #9cc2e8;
    --repeater-color-status-offline-accent: #ffe082;
    --repeater-color-sql-active: #b00020;
    --repeater-color-sql-open: #1867c0;
    --repeater-color-sql-off: #9e9e9e;
    --repeater-color-sql-unknown: #9e9e9e;
}

:root[data-repeater-theme="openfreemap-dark"] {
    color-scheme: dark;
    --repeater-color-curacao-background: #202020;
    --repeater-color-curacao-foreground: #eeeeee;
    --repeater-color-curacao-border: #555555;
    --repeater-color-background: #0c0c0c;
    --repeater-color-page-gradient-top: #151515;
    --repeater-color-page-gradient-bottom: #0c0c0c;
    --repeater-color-panel-bg: rgba(26, 26, 26, 0.95);
    --repeater-color-panel-border: #3b3b3b;
    --repeater-color-panel-text: #c8c8c8;
    --repeater-color-panel-shadow: rgba(0, 0, 0, 0.7);
    --repeater-color-panel-hover: #252525;
    --repeater-color-link: #7aa7e0;
    --repeater-color-text: #e8e8e8;
    --repeater-color-text-muted: rgba(232, 232, 232, 0.65);
    --repeater-color-accent: #6f9ad6;
    --repeater-color-active: #66bb6a;
    --repeater-color-error: #ef7a85;
    --repeater-color-header-top: #1f1f1f;
    --repeater-color-header-bottom: #111111;
    --repeater-color-button-hover-bg: rgba(255, 255, 255, 0.1);
    --repeater-color-button-active-bg: rgba(255, 255, 255, 0.14);
    --repeater-color-button-border-light: rgba(255, 255, 255, 0.14);
    --repeater-color-button-border-dark: rgba(0, 0, 0, 0.6);
    --repeater-color-menu-scroll-bg: rgba(255, 255, 255, 0.04);
    --repeater-color-menu-item-hover-bg: rgba(255, 255, 255, 0.08);
    --repeater-color-menu-border-light: rgba(255, 255, 255, 0.1);
    --repeater-color-menu-border-dark: rgba(0, 0, 0, 0.4);
    --repeater-color-dropdown-shadow: rgba(0, 0, 0, 0.6);
    --repeater-color-language-border: rgba(0, 0, 0, 0.6);
    --repeater-color-language-border-light: rgba(255, 255, 255, 0.1);
    --repeater-color-language-active-shadow: rgba(255, 255, 255, 0.12);
    --repeater-color-site-info-bg-top: #3a3f47;
    --repeater-color-site-info-bg-bottom: #121417;
    --repeater-color-site-info-tint: rgba(20, 20, 20, 0.6);
    --repeater-color-site-info-receiver-list-text-shadow: rgba(0, 0, 0, 0.95);
    --repeater-color-site-info-receiver-list-text: #ffffff;
    --repeater-color-site-info-column-bg: rgba(255, 255, 255, 0.06);
    --repeater-color-site-info-column-hover: rgba(255, 255, 255, 0.12);
    --repeater-color-site-info-column-selected: rgba(255, 255, 255, 0.16);
    --repeater-color-site-info-border-light: rgba(255, 255, 255, 0.14);
    --repeater-color-site-info-border-dark: rgba(0, 0, 0, 0.6);
    --repeater-color-site-info-text-shadow: rgba(0, 0, 0, 0.8);
    --repeater-color-input-bg: #1b1b1b;
    --repeater-color-input-text: #e8e8e8;
    --repeater-color-input-border: #4a4a4a;
    --repeater-color-stations-icon-color: #ffffff;
    --repeater-color-stations-text: #e8e8e8;
    --repeater-color-stations-border-light: rgba(255, 255, 255, 0.1);
    --repeater-color-stations-active-bg: #b00020;
    --repeater-color-stations-icon-bg: rgba(0, 0, 0, 0.4);
    --repeater-color-stations-label-shadow: rgba(0, 0, 0, 0.65);
    --repeater-color-stations-track-qrv: #ff5252;
    --repeater-color-stations-track: #81c784;
    --repeater-color-timeline-bg: #171717;
    --repeater-color-timeline-panel-border: rgba(255, 255, 255, 0.08);
    --repeater-color-timeline-panel-shadow: rgba(0, 0, 0, 0.5);
    --repeater-color-timeline-waveform-ink: #e8e8e8;
    --repeater-color-timeline-waveform-receiver-light: #60cf8c;
    --repeater-color-timeline-waveform-receiver-dark: #24a88a;
    --repeater-color-timeline-waveform-echolink-light: #c860cf;
    --repeater-color-timeline-waveform-echolink-dark: #a324a8;
    --repeater-color-timeline-waveform-pending: #777777;
    --repeater-color-timeline-waveform-cursor: #fb8c00;
    --repeater-color-audio-levels-bg: #171717;
    --repeater-color-audio-levels-text: #e8e8e8;
    --repeater-color-audio-levels-track: rgba(255, 255, 255, 0.1);
    --repeater-color-audio-levels-border: rgba(255, 255, 255, 0.25);
    --repeater-color-audio-levels-scale: #bdbdbd;
    --repeater-color-audio-levels-tick: rgba(189, 189, 189, 0.7);
    --repeater-color-measure-bg: rgba(26, 26, 26, 0.95);
    --repeater-color-measure-border: #6f9ad6;
    --repeater-color-measure-text: #d0d0d0;
    --repeater-color-map-loading: #6f9ad6;
    --repeater-color-rx-circle: #ffffff;
    --repeater-color-multilateration-circle: #9575cd;
    --repeater-color-map-background: #0c0c0c;
    --repeater-color-map-button-bg: rgba(60, 66, 85, 0.8);
    --repeater-color-map-error-bg: rgba(26, 26, 26, 0.95);
    --repeater-color-map-error-border: #ef7a85;
    --repeater-color-map-error-text: #ef7a85;
    --repeater-color-status-bg: rgba(26, 26, 26, 0.94);
    --repeater-color-status-border: #3b3b3b;
    --repeater-color-status-text: #d0d0d0;
    --repeater-color-status-updating-accent: #7aa7e0;
    --repeater-color-status-offline-accent: #ffb74d;
    --repeater-color-sql-active: #b00020;
    --repeater-color-sql-open: #1867c0;
    --repeater-color-sql-off: #9e9e9e;
    --repeater-color-sql-unknown: #9e9e9e;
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
    border: 1px solid var(--repeater-color-language-border);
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

