/**
 * Base class for every custom element in the application.
 *
 * Responsible for web component plumbing only: shadow DOM creation, style
 * adoption, attribute observation and the render lifecycle. It stays unaware
 * of data stores, routing, authentication and any other domain concept.
 *
 * Extension points for descendants:
 *   - ownObservedAttributes : attribute names this class alone reacts to. Names
 *                             declared higher up the chain are merged in.
 *   - ownStyles             : CSS blocks this class alone adopts, also merged.
 *   - createRenderRoot      : where this element renders. The default reuses a
 *                             parser-attached shadow root or attaches one; a
 *                             descendant may return a light element instead, or
 *                             return null to defer the decision until it has the
 *                             data it needs.
 *   - CanRender             : whether a render may run yet, checked before every
 *                             render request.
 *   - onConnected           : the element was attached to the document.
 *   - onDisconnected        : the element was removed from the document.
 *   - onAttributeChanged    : an observed attribute changed, before re-render.
 *   - render                : the only place where a descendant writes markup.
 */

import { ListenerScope } from "../ListenerScope.js";

const styleSheetCache = new WeakMap<Function, CSSStyleSheet>();

function collectInheritedValues<TValue>(ctor: Function, propertyName: string): TValue[] {

    const values: TValue[] = [];

    for (let current: unknown = ctor;
        current !== null && current !== HTMLElement;
        current = Object.getPrototypeOf(current)) {

        const declared = (current as Record<string, unknown>)[propertyName];

        if (!Array.isArray(declared)) continue;

        for (const value of declared as TValue[]) {

            if (!values.includes(value)) values.push(value);
        }
    }

    return values;
}

function hasLightRenderRoot(element: HTMLElement): boolean {

    for (let i = 0; i < element.children.length; i++) {

        if (element.children[i].tagName === 'LIGHT-TEMPLATE') return true;
    }

    return false;
}

export abstract class WebComponentBase extends HTMLElement {

    protected static get ownObservedAttributes(): ReadonlyArray<string> {

        return [];
    }
    protected static get ownStyles(): ReadonlyArray<string> {

        return [];
    }
    public static get observedAttributes(): string[] {

        return collectInheritedValues<string>(this, 'ownObservedAttributes');
    }

    protected static getStyleSheet(): CSSStyleSheet | null {

        const cached = styleSheetCache.get(this);

        if (cached !== undefined) return cached;

        const cssText = collectInheritedValues<string>(this, 'ownStyles').join('\n');

        if (cssText.trim().length === 0) return null;

        const styleSheet = new CSSStyleSheet();

        styleSheet.replaceSync(cssText);
        styleSheetCache.set(this, styleSheet);

        return styleSheet;
    }

    /**
     * True when the document parser left a render root behind, which it only
     * does when the server rendered this element: either an attached shadow
     * root from a <template shadowrootmode>, or a <light-template> container
     * for a page that is rendered into the light DOM.
     *
     * Read here in the constructor because this is the only moment the
     * distinction is still available. It is only readable at all because the
     * bundle is a module script, so the upgrade happens after parsing and the
     * subtree is already in place.
     */
    protected readonly serverRendered: boolean;

    private renderRoot: HTMLElement | ShadowRoot | null = null;
    private readonly connectionListeners: ListenerScope = new ListenerScope();

    constructor() {

        super();

        this.serverRendered = this.shadowRoot !== null || hasLightRenderRoot(this);

        // A parser-attached root is live from the start, so its styles go on
        // now. Nothing is created here: an element that is going to render asks
        // for its root through RenderRoot once it is ready to.
        if (this.shadowRoot !== null) {

            this.applyOwnStyles(this.shadowRoot);
        }
    }

    /**
     * Creates the element this class renders into. The default is a shadow
     * root, reusing the one the parser attached. A descendant that renders
     * into the light DOM returns that element instead, and a descendant that
     * cannot decide yet returns null.
     *
     * Creating a root is irreversible and attachShadow throws on a second
     * call, so an override must decide at most once.
     */
    protected createRenderRoot(): HTMLElement | ShadowRoot | null {

        if (this.shadowRoot !== null) return this.shadowRoot;

        const root = this.attachShadow({ mode: 'open' });

        this.applyOwnStyles(root);

        return root;
    }

    /**
     * The element this class renders into, created on first use. A null return
     * is not memoized, so a deferred decision is retried on the next call.
     * Callers must not reach for this before CanRender is true.
     */
    protected get RenderRoot(): HTMLElement | ShadowRoot | null {

        if (this.renderRoot === null) {

            this.renderRoot = this.createRenderRoot();
        }

        return this.renderRoot;
    }

    protected get Shadow(): ShadowRoot {

        return this.RenderRoot as ShadowRoot;
    }

    private applyOwnStyles(root: ShadowRoot): void {

        const styleSheet = (this.constructor as typeof WebComponentBase).getStyleSheet();

        if (styleSheet !== null) {

            root.adoptedStyleSheets = [styleSheet];
        }
    }

    protected getAttributeValue(name: string): string | null {

        const value = this.getAttribute(name);

        return value === null || value.length === 0 ? null : value;
    }

    /**
     * Adds a window listener that is removed automatically when the element
     * disconnects.
     */
    protected listen<K extends keyof WindowEventMap>(
        eventName: K,
        handler: (event: WindowEventMap[K]) => void,
        options?: boolean | AddEventListenerOptions
    ): void;
    protected listen(
        eventName: string,
        handler: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
    ): void;
    protected listen(
        eventName: string,
        handler: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
    ): void {

        this.connectionListeners.listen(window, eventName, handler, options);
    }

    /**
     * Whether a render may run. A descendant that needs data before it can
     * render overrides this to say so.
     */
    protected get CanRender(): boolean {

        return true;
    }

    protected requestRender(): void {

        // h() applies props before the element is inserted, so
        // attributeChangedCallback fires before this is connected, and an
        // ungated render there would create a root too early
        if (!this.isConnected || !this.CanRender) return;

        this.render();
    }

    public connectedCallback(): void {

        this.onConnected();
        this.requestRender();
    }

    public disconnectedCallback(): void {

        this.connectionListeners.clear();
        this.onDisconnected();
    }

    public attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {

        if (oldValue === newValue) return;

        this.onAttributeChanged(name, oldValue, newValue);

        this.requestRender();
    }

    // #region Lifecycle hooks

    protected onConnected(): void {

        // override in subclass
    }

    protected onDisconnected(): void {

        // override in subclass
    }

    protected onAttributeChanged(name: string, oldValue: string | null, newValue: string | null): void {

        // override in subclass
    }

    protected render(): void {

        // override in subclass
    }

    // #endregion
}
