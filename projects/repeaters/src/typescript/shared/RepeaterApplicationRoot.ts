export function getApplicationRoot(): string {
  try {
    return new URL(".", document.baseURI).href;
  } catch (error) {
    return document.location.origin + "/";
  }
}
