export type JsxChild = Node | string | number | boolean | null | undefined | ReadonlyArray<JsxChild>;

type JsxEventHandlerProps = {
    onClick?: (event: MouseEvent) => void;
    onInput?: (event: Event) => void;
    onChange?: (event: Event) => void;
    onKeyDown?: (event: KeyboardEvent) => void;
};

type JsxCommonProps = {
    className?: string;
    children?: JsxChild;
    title?: string;
    role?: string;
    [attribute: `aria-${string}`]: string | number | boolean | undefined;
    [attribute: `data-${string}`]: string | number | boolean | undefined;
} & JsxEventHandlerProps;

type JsxElementProps<TTag extends keyof HTMLElementTagNameMap> =
    Partial<Omit<HTMLElementTagNameMap[TTag], "children" | "className" | "title" | "role">> & JsxCommonProps;

type JsxIntrinsicElements = {
    [TTag in keyof HTMLElementTagNameMap]: JsxElementProps<TTag>;
};

declare global {
    namespace JSX {
        interface Element extends HTMLElement { }
        interface ElementChildrenAttribute {
            children: {};
        }
        type IntrinsicElements = JsxIntrinsicElements;
    }
}

export function h(
    tag: string,
    props: Record<string, unknown> | null,
    ...children: JsxChild[]
): JSX.Element;
export function h(
    tag: Function,
    props: Record<string, unknown> | null,
    ...children: JsxChild[]
): HTMLElement | DocumentFragment;
export function h(
    tag: string | Function,
    props: Record<string, unknown> | null,
    ...children: JsxChild[]
): HTMLElement | DocumentFragment {
    // Handle Functional Component / Fragments
    if (typeof tag === 'function') {
        return (tag as (componentProps: Record<string, unknown>) => HTMLElement | DocumentFragment)({ ...props, children });
    }

    const element = document.createElement(tag);

    if (props) {
        for (const [key, value] of Object.entries(props)) {
            if (key.startsWith('on') && typeof value === 'function') {
                // Event listeners: onClick -> click
                element.addEventListener(key.substring(2).toLowerCase(), value as EventListener);
            } else if (key === 'className') {
                element.className = value as string;
            } else if (key in element) {
                // Native properties
                (element as unknown as Record<string, unknown>)[key] = value;
            } else {
                // HTML attributes
                element.setAttribute(key, String(value));
            }
        }
    }

    // Append children recursively
    const appendChild = (child: JsxChild) => {
        if (child === null || child === undefined || typeof child === 'boolean') return;
        if (Array.isArray(child)) {
            for (const item of child as ReadonlyArray<JsxChild>) appendChild(item);
        } else if (child instanceof Node) {
            element.appendChild(child);
        } else {
            element.appendChild(document.createTextNode(String(child)));
        }
    };

    children.forEach(appendChild);
    return element;
}

export function Fragment(props: { children?: JsxChild }): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const appendChild = (child: JsxChild): void => {
        if (child === null || child === undefined || typeof child === 'boolean') return;
        if (Array.isArray(child)) {
            for (const item of child as ReadonlyArray<JsxChild>) appendChild(item);
        } else if (child instanceof Node) fragment.appendChild(child);
        else if (typeof child === 'string' || typeof child === 'number') {
            fragment.appendChild(document.createTextNode(String(child)));
        }
    };
    appendChild(props?.children);
    return fragment;
}
