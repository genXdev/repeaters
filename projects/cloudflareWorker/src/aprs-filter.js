export function filterAprsSnapshot(snapshot, nowMs, expiryMs) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  const minimumMom = nowMs - expiryMs;
  const result = { ...snapshot };

  for (const key of ["aprsQrvList", "aprsTrackedList"]) {
    if (!Array.isArray(result[key])) continue;
    result[key] = result[key].filter((station) =>
      station &&
      typeof station === "object" &&
      station.mom !== undefined &&
      station.mom !== null &&
      Number(station.mom) >= minimumMom);
  }

  return result;
}
