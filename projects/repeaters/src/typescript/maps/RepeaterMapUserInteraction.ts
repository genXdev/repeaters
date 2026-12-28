const DragThresholdPixels: number = 4;
const InteractiveTargetSelector: string = "button, a, input, select, textarea, [role='button']";
const MoveKeys: ReadonlySet<string> = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End"
]);
const ZoomKeys: ReadonlySet<string> = new Set<string>([
  "+",
  "=",
  "-",
  "_",
  "PageUp",
  "PageDown"
]);

export type MapUserInteractionKind = "move" | "zoom";

function isInteractiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(InteractiveTargetSelector) !== null;
}

export function attachMapUserInteractionDetector(
  container: HTMLElement,
  viewControlSelector: string,
  onUserViewInteraction: (kind: MapUserInteractionKind) => void
): () => void {
  const activePointers: Map<number, { x: number; y: number }> = new Map<number, { x: number; y: number }>();
  let pointerGestureTriggered: boolean = false;
  let lastTapTime: number = 0;
  let lastTapX: number = 0;
  let lastTapY: number = 0;

  const onPointerMove = (event: PointerEvent): void => {
    const start: { x: number; y: number } | undefined = activePointers.get(event.pointerId);
    if (!start || pointerGestureTriggered) return;

    const deltaX: number = event.clientX - start.x;
    const deltaY: number = event.clientY - start.y;
    if (deltaX * deltaX + deltaY * deltaY < DragThresholdPixels * DragThresholdPixels) return;

    pointerGestureTriggered = true;
    onUserViewInteraction(activePointers.size > 1 ? "zoom" : "move");
  };

  const onPointerEnd = (event: PointerEvent): void => {
    const start: { x: number; y: number } | undefined = activePointers.get(event.pointerId);
    const tapCandidate: boolean = event.type === "pointerup" &&
      event.pointerType === "touch" &&
      start !== undefined &&
      !pointerGestureTriggered &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < DragThresholdPixels;

    activePointers.delete(event.pointerId);
    if (activePointers.size === 0) {
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerEnd, true);
      window.removeEventListener("pointercancel", onPointerEnd, true);
      pointerGestureTriggered = false;
    }
    if (!tapCandidate) return;

    const now: number = performance.now();
    if (now - lastTapTime <= 350 && Math.hypot(event.clientX - lastTapX, event.clientY - lastTapY) <= 30) {
      lastTapTime = 0;
      onUserViewInteraction("zoom");
      return;
    }
    lastTapTime = now;
    lastTapX = event.clientX;
    lastTapY = event.clientY;
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (isInteractiveTarget(event.target)) return;

    const trackingStarted: boolean = activePointers.size === 0;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!trackingStarted) return;

    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerEnd, true);
    window.addEventListener("pointercancel", onPointerEnd, true);
  };

  const onWheel = (event: WheelEvent): void => {
    if (isInteractiveTarget(event.target)) return;
    onUserViewInteraction("zoom");
  };

  const onDoubleClick = (event: MouseEvent): void => {
    if (isInteractiveTarget(event.target)) return;
    onUserViewInteraction("zoom");
  };

  const onClick = (event: MouseEvent): void => {
    if (event.target instanceof Element && event.target.closest(viewControlSelector) !== null) {
      onUserViewInteraction("zoom");
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isInteractiveTarget(event.target)) return;
    if (ZoomKeys.has(event.key)) {
      onUserViewInteraction("zoom");
    } else if (MoveKeys.has(event.key)) {
      onUserViewInteraction("move");
    }
  };

  container.addEventListener("pointerdown", onPointerDown, true);
  container.addEventListener("wheel", onWheel, { capture: true, passive: true });
  container.addEventListener("dblclick", onDoubleClick, true);
  container.addEventListener("click", onClick, true);
  container.addEventListener("keydown", onKeyDown, true);

  return (): void => {
    container.removeEventListener("pointerdown", onPointerDown, true);
    container.removeEventListener("wheel", onWheel, true);
    container.removeEventListener("dblclick", onDoubleClick, true);
    container.removeEventListener("click", onClick, true);
    container.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerup", onPointerEnd, true);
    window.removeEventListener("pointercancel", onPointerEnd, true);
    activePointers.clear();
    pointerGestureTriggered = false;
    lastTapTime = 0;
  };
}
