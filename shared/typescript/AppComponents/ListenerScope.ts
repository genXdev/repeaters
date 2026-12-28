/**
 * Groups event listeners and cleanup callbacks so they can be released
 * together when the owning element detaches or disconnects.
 */
export class ListenerScope {

    private readonly cleanups: Array<() => void> = [];

    public listen<K extends keyof WindowEventMap>(
        target: Window,
        eventName: K,
        handler: (event: WindowEventMap[K]) => void,
        options?: boolean | AddEventListenerOptions
    ): void;
    public listen(
        target: EventTarget,
        eventName: string,
        handler: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
    ): void;
    public listen(
        target: EventTarget,
        eventName: string,
        handler: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions
    ): void {

        target.addEventListener(eventName, handler, options);
        this.cleanups.push((): void => target.removeEventListener(eventName, handler, options));
    }

    public addCleanup(cleanup: () => void): void {

        this.cleanups.push(cleanup);
    }

    public clear(): void {

        const cleanups: Array<() => void> = this.cleanups.splice(0, this.cleanups.length);

        for (const cleanup of cleanups.reverse()) {

            cleanup();
        }
    }
}
