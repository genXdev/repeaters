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
    scrollToElement(element: HTMLElement | string, time?: number, offsetX?: boolean | number, offsetY?: boolean | number, easing?: unknown): void;
}

interface IScrollConstructor {
    new(element: string | HTMLElement, options?: IScrollOptions): IScroll;
}

declare const IScroll: IScrollConstructor;

interface FlvJsPlayer {
    attachMediaElement(element: HTMLMediaElement): void;
    load(): void;
    play(): Promise<void> | void;
    pause(): void;
    unload(): void;
    detachMediaElement(): void;
    destroy(): void;
    on(event: string, handler: (...args: any[]) => void): void;
}

interface FlvJsLib {
    createPlayer(mediaDataSource: unknown, config?: unknown): FlvJsPlayer;
    isSupported(): boolean;
    Events: { ERROR: string; LOADING_COMPLETE: string };
}

interface Window {
    flvjs?: FlvJsLib;
}
