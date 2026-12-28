import { clamp } from "./RepeaterMath.js";

export interface RepeaterScrollView {
  readonly offsetX: number;
  readonly offsetY: number;
  scrollTo(offsetX: number, offsetY?: number, durationMilliseconds?: number): void;
  on(eventName: string, handler: () => void): void;
  refresh(): void;
  destroy(): void;
}

export class IScrollView implements RepeaterScrollView {

  private scroller: IScroll | null = null;

  constructor(element: HTMLElement, options: IScrollOptions) {
    if (typeof IScroll === "function") {
      this.scroller = new IScroll(element, options);
    }
  }

  public get isActive(): boolean {
    return this.scroller !== null;
  }

  public get offsetX(): number {
    return this.scroller ? this.scroller.x * -1 : 0;
  }

  public get offsetY(): number {
    return this.scroller ? this.scroller.y * -1 : 0;
  }

  public scrollTo(offsetX: number, offsetY: number = 0, durationMilliseconds: number = 0): void {
    this.scroller?.scrollTo(offsetX * -1, offsetY * -1, durationMilliseconds);
  }

  public on(eventName: string, handler: () => void): void {
    this.scroller?.on(eventName, handler);
  }

  public refresh(): void {
    this.scroller?.refresh();
  }

  public destroy(): void {
    this.scroller?.destroy();
    this.scroller = null;
  }
}

export class NativeScrollView implements RepeaterScrollView {

  private readonly handlers: Map<string, Array<() => void>> = new Map<string, Array<() => void>>();
  private scrollEndTimer: number = 0;
  private scrolling: boolean = false;
  private programmatic: boolean = false;
  private programmaticResetTimer: number = 0;
  private animationFrame: number = 0;
  private readonly onScrollHandler = (): void => this.handleScroll();

  constructor(private readonly element: HTMLElement) {
    element.style.overflowX = "auto";
    element.style.overflowY = "hidden";
    (element.style as CSSStyleDeclaration & { webkitOverflowScrolling?: string }).webkitOverflowScrolling = "touch";
    element.style.touchAction = "pan-x";
    element.addEventListener("scroll", this.onScrollHandler, { passive: true });
  }

  public get offsetX(): number {
    return this.element.scrollLeft;
  }

  public get offsetY(): number {
    return this.element.scrollTop;
  }

  public scrollTo(offsetX: number, offsetY: number = 0, durationMilliseconds: number = 0): void {
    const maximum: number = Math.max(0, this.element.scrollWidth - this.element.clientWidth);
    const target: number = clamp(offsetX, 0, maximum);

    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = 0;
    }
    if (this.programmaticResetTimer) {
      clearTimeout(this.programmaticResetTimer);
      this.programmaticResetTimer = 0;
    }

    this.programmatic = true;

    if (durationMilliseconds <= 0) {
      this.element.scrollLeft = target;
      this.scheduleProgrammaticEnd(80);
      return;
    }

    const start: number = this.element.scrollLeft;
    const startedAt: number = performance.now();

    const step = (now: number): void => {
      const progress: number = Math.min(1, (now - startedAt) / durationMilliseconds);
      const eased: number = 1 - (1 - progress) * (1 - progress);
      this.element.scrollLeft = start + ((target - start) * eased);
      if (progress < 1) {
        this.animationFrame = requestAnimationFrame(step);
      } else {
        this.animationFrame = 0;
        this.scheduleProgrammaticEnd(80);
      }
    };
    this.animationFrame = requestAnimationFrame(step);
  }

  private scheduleProgrammaticEnd(delayMilliseconds: number): void {
    if (this.programmaticResetTimer) clearTimeout(this.programmaticResetTimer);
    this.programmaticResetTimer = window.setTimeout((): void => {
      this.programmaticResetTimer = 0;
      this.programmatic = false;
    }, delayMilliseconds);
  }

  public on(eventName: string, handler: () => void): void {
    const list = this.handlers.get(eventName) ?? [];
    list.push(handler);
    this.handlers.set(eventName, list);
  }

  public refresh(): void {
  }

  public destroy(): void {
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = 0;
    }
    if (this.scrollEndTimer) {
      clearTimeout(this.scrollEndTimer);
      this.scrollEndTimer = 0;
    }
    if (this.programmaticResetTimer) {
      clearTimeout(this.programmaticResetTimer);
      this.programmaticResetTimer = 0;
    }
    this.element.removeEventListener("scroll", this.onScrollHandler);
    this.element.style.overflowX = "";
    this.element.style.overflowY = "";
    (this.element.style as CSSStyleDeclaration & { webkitOverflowScrolling?: string }).webkitOverflowScrolling = "";
    this.element.style.touchAction = "";
    this.handlers.clear();
  }

  private handleScroll(): void {
    if (this.programmatic) return;

    if (!this.scrolling) {
      this.scrolling = true;
      this.emit("scrollStart");
    }

    if (this.scrollEndTimer) clearTimeout(this.scrollEndTimer);
    this.scrollEndTimer = window.setTimeout((): void => {
      this.scrollEndTimer = 0;
      this.scrolling = false;
      this.emit("scrollEnd");
    }, 150);
  }

  private emit(eventName: string): void {
    for (const handler of this.handlers.get(eventName) ?? []) handler();
  }
}
