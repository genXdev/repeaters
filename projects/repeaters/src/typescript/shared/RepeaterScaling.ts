const knownLayoutClasses: ReadonlyArray<string> = [
  "portrait",
  "landscape",
  "small",
  "medium",
  "compact",
  "large"
];

let scalingInitialized: boolean = false;

function isMobileClient(): boolean {
  const userAgent: string = navigator.userAgent || "";
  if (/Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(userAgent)) return true;
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

function calculateDynamicScale(minimum: number, maximumInput: number, size: number): number {
  const maximum: number = maximumInput - 1;
  const difference: number = maximum - minimum;
  const into: number = size - minimum;
  const ratio: number = difference === 0 ? 0 : into / difference;
  const origin: number = minimum / maximum;
  const target: number = 1;

  return target * (origin + ((target - origin) * ratio));
}

export function initializeRepeaterScaling(): void {
  if (scalingInitialized) return;
  scalingInitialized = true;

  const htmlElement: HTMLElement = document.documentElement;
  const mobile: boolean = isMobileClient();
  const dynamicElement: HTMLElement | null = document.getElementById("dynamic");

  const updateScaling = (): void => {
    const knownClasses: string[] = Array.from(htmlElement.classList).filter((className: string): boolean =>
      !knownLayoutClasses.includes(className) && !className.startsWith("size"));

    const width: number = window.innerWidth;
    const height: number = window.innerHeight;
    const isLandscape: boolean = width >= height;
    const size: number = width;

    knownClasses.push("scaled", mobile ? "mobile" : "desktop");
    knownClasses.push(isLandscape ? "landscape" : "portrait");

    if (mobile && isLandscape) {
      knownClasses.push("compact", "medium");
    } else if (mobile && !isLandscape) {
      knownClasses.push("compact", "small");
    } else if (!mobile && isLandscape) {
      knownClasses.push("large");
    } else {
      knownClasses.push("compact", "medium");
    }

    let sizeClass: string = "size240";
    let scale: number = calculateDynamicScale(0, 240, size);

    if (size > 240) { sizeClass = "size320"; scale = calculateDynamicScale(240, 320, size); }
    if (size > 320) { sizeClass = "size480"; scale = calculateDynamicScale(320, 480, size); }
    if (size > 480) { sizeClass = "size640"; scale = calculateDynamicScale(480, 640, size); }
    if (size > 640) { sizeClass = "size800"; scale = calculateDynamicScale(640, 800, size); }
    if (size > 800) { sizeClass = "size1024"; scale = calculateDynamicScale(800, 1024, size); }
    if (size > 1024) { sizeClass = "size1200"; scale = calculateDynamicScale(1024, 1200, size); }
    if (size > 1200) { sizeClass = "size1280"; scale = calculateDynamicScale(1200, 1280, size); }
    if (size > 1280) { sizeClass = "size1360"; scale = calculateDynamicScale(1280, 1360, size); }
    if (size > 1360) { sizeClass = "size1440"; scale = calculateDynamicScale(1360, 1440, size); }
    if (size > 1440) { sizeClass = "size1536"; scale = calculateDynamicScale(1440, 1536, size); }
    if (size > 1536) { sizeClass = "size1600"; scale = calculateDynamicScale(1536, 1600, size); }
    if (size > 1600) { sizeClass = "size1680"; scale = calculateDynamicScale(1600, 1680, size); }
    if (size > 1680) { sizeClass = "size1920"; scale = calculateDynamicScale(1680, 1920, size); }
    if (size > 1920) { scale = calculateDynamicScale(1920, 2400, size); }
    if (size > 2400) { sizeClass = "size2560"; scale = calculateDynamicScale(2400, 2560, size); }

    knownClasses.push(sizeClass);
    htmlElement.className = knownClasses.join(" ");

    if (dynamicElement) {
      dynamicElement.style.fontSize = scale + "em";
    }
  };

  window.addEventListener("resize", updateScaling);
  window.addEventListener("orientationchange", updateScaling);
  updateScaling();
}
