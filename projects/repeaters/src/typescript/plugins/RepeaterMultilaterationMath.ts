import type { LatLon } from "../shared/RepeaterMapContext.js";

const EarthRadiusMeters: number = 6371008.8;
const DegreesToRadians: number = Math.PI / 180;
const RadiansToDegrees: number = 180 / Math.PI;

export type MultilaterationMethod =
  | "Waiting"
  | "Two-receiver estimate"
  | "Trilateration"
  | "Multilateration";

export interface MultilaterationReceiver {
  id: string;
  location: LatLon;
  mapLocation: LatLon;
  sql: string;
  distanceEstimate?: number;
}

export interface MultilaterationEstimate {
  method: MultilaterationMethod;
  location: LatLon | null;
  rmsMeters: number | null;
  participants: MultilaterationReceiver[];
  reason?: string;
}

export interface MultilaterationOptions {
  minimumReceivers?: number;
  includeClosed?: boolean;
}

function normalizeLongitude(longitude: number): number {
  return ((longitude + 540) % 360) - 180;
}

function isValidLocation(location: LatLon | null | undefined): boolean {
  return Boolean(location) &&
    Number.isFinite(location!.lat) &&
    Number.isFinite(location!.lon) &&
    Math.abs(location!.lat) <= 90 &&
    Math.abs(location!.lon) <= 180;
}

export function distanceMeters(first: LatLon, second: LatLon): number {
  const dLat: number = (second.lat - first.lat) * DegreesToRadians;
  const dLon: number = (second.lon - first.lon) * DegreesToRadians;
  const h: number = Math.sin(dLat / 2) ** 2 +
    Math.cos(first.lat * DegreesToRadians) *
    Math.cos(second.lat * DegreesToRadians) *
    Math.sin(dLon / 2) ** 2;
  return 2 * EarthRadiusMeters * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function bearingDegrees(first: LatLon, second: LatLon): number {
  const lat1: number = first.lat * DegreesToRadians;
  const lat2: number = second.lat * DegreesToRadians;
  const dLon: number = (second.lon - first.lon) * DegreesToRadians;
  return Math.atan2(
    Math.sin(dLon) * Math.cos(lat2),
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)) * RadiansToDegrees;
}

export function offsetLocation(origin: LatLon, distance: number, bearing: number): LatLon {
  const lat1: number = origin.lat * DegreesToRadians;
  const lon1: number = origin.lon * DegreesToRadians;
  const angularDistance: number = distance / EarthRadiusMeters;
  const heading: number = bearing * DegreesToRadians;
  const lat2: number = Math.asin(Math.max(-1, Math.min(1,
    Math.sin(lat1) * Math.cos(angularDistance) +
    Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(heading))));
  const lon2: number = lon1 + Math.atan2(
    Math.sin(heading) * Math.sin(angularDistance) * Math.cos(lat1),
    Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: lat2 * RadiansToDegrees, lon: normalizeLongitude(lon2 * RadiansToDegrees) };
}

export function effectiveHorizonMeters(agl: number | undefined, targetAgl: number = 10): number | undefined {
  if (agl === undefined || targetAgl === undefined) return undefined;
  if (!Number.isFinite(agl) || !Number.isFinite(targetAgl) || agl < 0 || targetAgl < 0) return undefined;
  const effectiveEarthRadius: number = EarthRadiusMeters * 4 / 3;
  return Math.sqrt(2 * effectiveEarthRadius * agl) + Math.sqrt(2 * effectiveEarthRadius * targetAgl);
}

export function computeDistanceEstimate(agl: number | undefined, level: number | undefined): number | undefined {
  if (level === undefined || !Number.isFinite(level)) return undefined;
  const horizon: number | undefined = effectiveHorizonMeters(agl);
  if (horizon === undefined) return undefined;
  return horizon * (1 - Math.min(100, Math.max(0, level)) / 100);
}

function solveMultilateration(
  receivers: MultilaterationReceiver[]
): { location?: LatLon; reason?: string } {
  const reference: LatLon = receivers[0].location;
  const toLocal = (location: LatLon): [number, number] => {
    const distance: number = distanceMeters(reference, location);
    const bearing: number = bearingDegrees(reference, location) * DegreesToRadians;
    return [distance * Math.sin(bearing), distance * Math.cos(bearing)];
  };
  const fromLocal = (point: [number, number]): LatLon => offsetLocation(
    reference,
    Math.hypot(point[0], point[1]),
    Math.atan2(point[0], point[1]) * RadiansToDegrees);

  const items = receivers.map((receiver) => ({ receiver: receiver, xy: toLocal(receiver.location) }));
  const centroid: [number, number] = [
    items.reduce((sum: number, item): number => sum + item.xy[0], 0) / items.length,
    items.reduce((sum: number, item): number => sum + item.xy[1], 0) / items.length
  ];

  let sxx: number = 0;
  let sxy: number = 0;
  let syy: number = 0;
  for (const item of items) {
    const dx: number = item.xy[0] - centroid[0];
    const dy: number = item.xy[1] - centroid[1];
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  const span: number = sxx + syy;
  if (span < 1 || (sxx * syy - sxy * sxy) / (span * span) < 1e-5) {
    return { reason: "Receiver geometry is coincident or nearly collinear" };
  }

  const centroidRadius: number = Math.max(...items.map((item): number =>
    Math.hypot(item.xy[0] - centroid[0], item.xy[1] - centroid[1])));
  const bound: number = Math.max(
    1e4,
    centroidRadius + Math.max(...receivers.map((receiver): number => receiver.distanceEstimate ?? 0)) * 2);

  const residuals = (point: [number, number]): number[] => {
    const location: LatLon = fromLocal(point);
    return receivers.map((receiver): number => {
      const distanceEstimate: number = receiver.distanceEstimate ?? 0;
      return (distanceMeters(location, receiver.location) - distanceEstimate) /
        Math.max(1e3, distanceEstimate * 0.15);
    });
  };

  const huberLoss = (values: number[]): number =>
    values.reduce((sum: number, value: number): number =>
      sum + (Math.abs(value) <= 1.5 ? value * value / 2 : 1.5 * (Math.abs(value) - 0.75)), 0);

  const clampPoint = (point: [number, number]): [number, number] => [
    Math.min(centroid[0] + bound, Math.max(centroid[0] - bound, point[0])),
    Math.min(centroid[1] + bound, Math.max(centroid[1] - bound, point[1]))
  ];

  const solveFrom = (start: [number, number]): { point: [number, number]; score: number } => {
    let point: [number, number] = [start[0], start[1]];
    let currentResiduals: number[] = residuals(point);
    let score: number = huberLoss(currentResiduals);
    let damping: number = 0.001;

    for (let iteration = 0; iteration < 80; iteration++) {
      const xResiduals: number[] = residuals([point[0] + 1, point[1]]);
      const yResiduals: number[] = residuals([point[0], point[1] + 1]);
      let a: number = 0;
      let b: number = 0;
      let c: number = 0;
      let g0: number = 0;
      let g1: number = 0;

      for (let index = 0; index < currentResiduals.length; index++) {
        const residual: number = currentResiduals[index];
        const weight: number = Math.abs(residual) <= 1.5 ? 1 : 1.5 / Math.abs(residual);
        const jx: number = xResiduals[index] - residual;
        const jy: number = yResiduals[index] - residual;
        a += weight * jx * jx;
        b += weight * jx * jy;
        c += weight * jy * jy;
        g0 += weight * jx * residual;
        g1 += weight * jy * residual;
      }

      const aDamped: number = a + damping * Math.max(a, 1e-12);
      const cDamped: number = c + damping * Math.max(c, 1e-12);
      const determinant: number = aDamped * cDamped - b * b;
      if (determinant <= 0 || !Number.isFinite(determinant)) break;

      const step: [number, number] = [
        (cDamped * g0 - b * g1) / determinant,
        (aDamped * g1 - b * g0) / determinant
      ];
      const candidate: [number, number] = clampPoint([point[0] - step[0], point[1] - step[1]]);
      const candidateResiduals: number[] = residuals(candidate);
      const candidateScore: number = huberLoss(candidateResiduals);

      if (candidateScore < score) {
        const moved: number = Math.hypot(candidate[0] - point[0], candidate[1] - point[1]);
        point = candidate;
        currentResiduals = candidateResiduals;
        score = candidateScore;
        damping = Math.max(1e-9, damping / 3);
        if (moved < 0.01) break;
      } else {
        damping *= 10;
        if (damping > 1e12) break;
      }
    }

    return { point: point, score: score };
  };

  const starts: Array<[number, number]> = [
    centroid,
    ...items.slice(0, 4).map((item): [number, number] => item.xy)
  ];
  const best = starts.map(solveFrom).sort((first, second): number => first.score - second.score)[0];
  if (!Number.isFinite(best.score) ||
      best.point.some((value: number, index: number): boolean =>
        Math.abs(value - centroid[index]) >= bound * 0.999)) {
    return { reason: "No stable solution within the regional search area" };
  }

  const location: LatLon = fromLocal(best.point);
  return isValidLocation(location)
    ? { location: location }
    : { reason: "No finite position solution" };
}

export function estimateMultilateration(
  receivers: MultilaterationReceiver[],
  options: MultilaterationOptions = {}
): MultilaterationEstimate {
  const requestedMinimum: number = options.minimumReceivers ?? 2;
  const minimum: number = [2, 3, 4].includes(requestedMinimum) ? requestedMinimum : 2;
  const includeClosed: boolean = options.includeClosed ?? false;

  const eligible = (receiver: MultilaterationReceiver): boolean =>
    receiver.sql === "open" ||
    receiver.sql === "active" ||
    (includeClosed && receiver.sql === "closed");

  const participants: MultilaterationReceiver[] = receivers
    .filter((receiver): boolean =>
      eligible(receiver) &&
      isValidLocation(receiver.location) &&
      receiver.distanceEstimate !== undefined &&
      Number.isFinite(receiver.distanceEstimate) &&
      receiver.distanceEstimate >= 0)
    .sort((first, second): number =>
      first.location.lat - second.location.lat ||
      first.location.lon - second.location.lon ||
      (first.distanceEstimate ?? 0) - (second.distanceEstimate ?? 0));

  const count: number = participants.length;
  const method: MultilaterationMethod = count === 2
    ? "Two-receiver estimate"
    : count === 3
      ? "Trilateration"
      : count >= 4
        ? "Multilateration"
        : "Waiting";

  const fail = (reason: string): MultilaterationEstimate => ({
    method: method,
    location: null,
    rmsMeters: null,
    participants: [],
    reason: reason
  });

  if (count < minimum) {
    return fail("Need at least " + minimum + " participating receivers (" + count + " available)");
  }

  let location: LatLon | null = null;
  if (count === 2) {
    const first: MultilaterationReceiver = participants[0];
    const second: MultilaterationReceiver = participants[1];
    const separation: number = distanceMeters(first.location, second.location);
    if (separation < 1) return fail("Receiver locations coincide");

    const totalDistance: number = (first.distanceEstimate ?? 0) + (second.distanceEstimate ?? 0);
    const ratio: number = totalDistance > 0 ? (first.distanceEstimate ?? 0) / totalDistance : 0.5;
    location = offsetLocation(first.location, separation * ratio, bearingDegrees(first.location, second.location));
  } else {
    const result = solveMultilateration(participants);
    if (!result.location) return fail(result.reason ?? "No finite position solution");
    location = result.location;
  }

  const rmsMeters: number = Math.sqrt(participants.reduce((sum: number, receiver): number => {
    const residual: number = distanceMeters(location as LatLon, receiver.location) - (receiver.distanceEstimate ?? 0);
    return sum + residual * residual;
  }, 0) / count);

  return {
    method: method,
    location: location,
    rmsMeters: rmsMeters,
    participants: participants
  };
}
