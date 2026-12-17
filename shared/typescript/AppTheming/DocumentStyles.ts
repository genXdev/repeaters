export function applyDocumentStyles(...styles: string[]): void {

    document.adoptedStyleSheets = [
        ...document.adoptedStyleSheets,
        ...styles.map(style => {

            const sheet = new CSSStyleSheet();

            sheet.replaceSync(style);

            return sheet;
        })
    ];
}
