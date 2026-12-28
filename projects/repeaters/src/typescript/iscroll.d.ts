interface IScrollOptions {
    mouseWheel?: boolean;
    scrollbars?: boolean;
    HWCompositing?: boolean;
    useTransition?: boolean;
    click?: boolean;
    tap?: boolean;
    scrollX?: boolean;
    scrollY?: boolean;
    bounce?: boolean;
    momentum?: boolean;
    eventPassthrough?: boolean | string;
}

interface IScroll {
    x: number;
    y: number;
    on(event: string, handler: () => void): void;
    off(event: string, handler: () => void): void;
    refresh(): void;
    destroy(): void;
    scrollTo(x: number, y: number, time?: number): void;
    scrollToElement(element: HTMLElement | string, time?: number, offsetX?: boolean | number, offsetY?: boolean | number, easing?: (value: number) => number): void;
}

interface IScrollConstructor {
    new(element: string | HTMLElement, options?: IScrollOptions): IScroll;
}

declare const IScroll: IScrollConstructor;
