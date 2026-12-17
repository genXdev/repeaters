declare global {
    namespace JSX {
        interface Element extends HTMLElement { }
        interface IntrinsicElements {
            [elemName: string]: any;
        }
    }
}

export function h(
    tag: string,
    props: Record<string, any> | null,
    ...children: any[]
): HTMLElement;
export function h(
    tag: Function,
    props: Record<string, any> | null,
    ...children: any[]
): HTMLElement | DocumentFragment;
export function h(
    tag: string | Function,
    props: Record<string, any> | null,
    ...children: any[]
): HTMLElement | DocumentFragment {
    // Handle Functional Component / Fragments
    if (typeof tag === 'function') {
        return tag({ ...props, children });
    }

    const element = document.createElement(tag);

    if (props) {
        for (const [key, value] of Object.entries(props)) {
            if (key.startsWith('on') && typeof value === 'function') {
                // Event listeners: onClick -> click
                element.addEventListener(key.substring(2).toLowerCase(), value);
            } else if (key === 'className') {
                element.className = value;
            } else if (key in element) {
                // Native properties
                (element as any)[key] = value;
            } else {
                // HTML attributes
                element.setAttribute(key, String(value));
            }
        }
    }

    // Append children recursively
    const appendChild = (child: any) => {
        if (child === null || child === undefined || typeof child === 'boolean') return;
        if (Array.isArray(child)) {
            child.forEach(appendChild);
        } else if (child instanceof Node) {
            element.appendChild(child);
        } else {
            element.appendChild(document.createTextNode(String(child)));
        }
    };

    children.forEach(appendChild);
    return element;
}

export function Fragment(props: { children?: any[] }): DocumentFragment {
    const fragment = document.createDocumentFragment();
    if (props?.children) {
        props.children.flat(Infinity).forEach((child) => {
            if (child instanceof Node) fragment.appendChild(child);
            else if (typeof child === 'string' || typeof child === 'number') {
                fragment.appendChild(document.createTextNode(String(child)));
            }
        });
    }
    return fragment;
}