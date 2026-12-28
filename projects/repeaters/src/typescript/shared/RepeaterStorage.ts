export type RepeaterStorageArea = "local" | "session";

function getStorage(area: RepeaterStorageArea): Storage {
  return area === "local" ? window.localStorage : window.sessionStorage;
}

export function readStoredString(area: RepeaterStorageArea, key: string): string | null {
  try {
    return getStorage(area).getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredString(area: RepeaterStorageArea, key: string, value: string): void {
  try {
    getStorage(area).setItem(key, value);
  } catch {
    // storage may be unavailable
  }
}

export function removeStoredValue(area: RepeaterStorageArea, key: string): void {
  try {
    getStorage(area).removeItem(key);
  } catch {
    // storage may be unavailable
  }
}

export function readStoredJson<T>(
  area: RepeaterStorageArea,
  key: string,
  parse: (value: unknown) => T | undefined
): T | undefined {
  try {
    const raw: string | null = getStorage(area).getItem(key);
    if (!raw) return undefined;
    return parse(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

export function writeStoredJson(area: RepeaterStorageArea, key: string, value: object): void {
  try {
    getStorage(area).setItem(key, JSON.stringify(value));
  } catch {
    // storage may be unavailable
  }
}
