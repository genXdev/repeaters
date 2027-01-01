import { AprsPacketTypes, PacketDecoder, PositionPacket } from "./aprs-packet-parser.js";

const TrackedLifetimeMilliseconds = 64800000;
const LongQrvExpiryMilliseconds = 25200000;
const MinimumWaypointChangeMeters = 20.0;
const WaypointAppendDistanceMeters = 50.0;
const MaxWaypointJumpMeters = 3000.0;

export class AprsStationTracker {

  constructor(config) {
    this.config = config;
    this.trackedLifetimeMs = TrackedLifetimeMilliseconds;
    this.stationExpiryMs = Number(config.stationExpiryMilliseconds ?? 900000);
    this.longQrvExpiryMs = LongQrvExpiryMilliseconds;
    this.maxTrackPositions = Math.max(10, Number(config.maxTrackPositionsPerStation ?? 720));
    this.minimumWaypointChangeMeters = nonNegativeNumber(
      config.minimumWaypointChangeMeters, MinimumWaypointChangeMeters);
    this.waypointAppendDistanceMeters = nonNegativeNumber(
      config.waypointAppendDistanceMeters, WaypointAppendDistanceMeters);
    this.maxWaypointJumpMeters = nonNegativeNumber(
      config.maxWaypointJumpMeters, MaxWaypointJumpMeters);
    this.bannedAPRSStations = normalizeBannedList(config.bannedAPRSStations);
    this.bannedAPRSTrackStations = normalizeBannedList(config.bannedAPRSTrackStations);
    this.repeaters = config.repeaters ?? {};
  }

  emptyState() {
    const qrv = {};
    for (const repeater of Object.keys(this.repeaters)) {
      qrv[repeater] = [];
    }
    return { qrv, tracked: [], echolink: [] };
  }

  processLine(line, trackerState, nowMs) {
    if (!trackerState.qrv || typeof trackerState.qrv !== "object") trackerState.qrv = {};
    if (!Array.isArray(trackerState.tracked)) trackerState.tracked = [];
    if (!Array.isArray(trackerState.echolink)) trackerState.echolink = [];

    line = String(line).replace(/[^\x00-\x7F]/g, "?").replace(/[\r\n]+$/, "");

    if (line.toUpperCase().startsWith("ER-")) {
      return { events: [], changed: false };
    }

    const headerEnd = line.indexOf(">");
    if (headerEnd === -1 || headerEnd <= 1 || headerEnd >= 15) {
      return { events: [], changed: false };
    }

    const callsign = line.slice(0, headerEnd);
    const lowerLine = line.toLowerCase();
    const events = [];
    let changed = false;
    const isQrt = lowerLine.includes("qrt ") || lowerLine.includes(" qrt");

    for (const [repeater, repeaterConfig] of Object.entries(this.repeaters)) {
      if (!trackerState.qrv[repeater]) {
        trackerState.qrv[repeater] = [];
      }

      for (const rule of repeaterConfig?.qrRules ?? []) {
        if (!matchesQrRule(rule, line, lowerLine, callsign)) continue;

        if (isQrt) {
          if (updateQrvStation(trackerState.qrv[repeater], callsign, nowMs, true, this.bannedAPRSStations, this.trackedLifetimeMs)) {
            events.push({ event: "Proxy:qrtStation", station: callsign, repeater });
            changed = true;
          }
        } else {
          if (updateQrvStation(trackerState.qrv[repeater], callsign, nowMs, false, this.bannedAPRSStations, this.trackedLifetimeMs)) {
            events.push({ event: "Proxy:qrvStation", station: callsign, repeater });
            changed = true;
          }
        }
      }
    }

    const decoded = PacketDecoder.decodePacket(line);
    if (decoded.type === AprsPacketTypes.Position && decoded.packet instanceof PositionPacket) {
      const packet = decoded.packet;
      if (packet.isMobileStation() || isQrvStation(trackerState, packet.Station)) {
        const newPosition = {
          alt: packet.Alt,
          crs: packet.Crs,
          lat: packet.Lat,
          lon: packet.Lon,
          mom: packet.Mom,
          spd: packet.Spd,
          symA: packet.SymA,
          symC: packet.SymC,
          symO: packet.SymO,
          repl: false
        };

        if (!isNorthSeaRestrictedArea(packet.Lat, packet.Lon) &&
          !this.bannedAPRSStations.includes(upperCallsignNoSsid(callsign))) {
          changed = true;

          const result = updateTrackedStationPositions(
            trackerState.tracked,
            packet.Station,
            newPosition,
            nowMs,
            packet.isMobileTrackSymbol(),
            this.trackedLifetimeMs,
            this.maxTrackPositions,
            this.minimumWaypointChangeMeters,
            this.waypointAppendDistanceMeters,
            this.maxWaypointJumpMeters);

          if (result.updated) {
            const event = { event: "Proxy:trackUpdate", station: packet.Station, pos: newPosition };
            if (result.reset) event.reset = true;
            events.push(event);
          }
        }
      }
    }

    return { events, changed };
  }

  cleanup(trackerState, nowMs) {
    let changed = false;

    for (const repeater of Object.keys(trackerState.qrv ?? {})) {
      const stations = trackerState.qrv[repeater];
      trackerState.qrv[repeater] = stations.filter((station) => {
        const age = station.mom - station.mom0;
        const remove = age > this.trackedLifetimeMs
          ? station.mom < nowMs - this.longQrvExpiryMs
          : station.mom < nowMs - this.stationExpiryMs;
        if (remove) changed = true;
        return !remove;
      });
    }

    const duetime60 = nowMs - 3600000;
    const duetime30 = nowMs - this.stationExpiryMs;
    const duetime7h = nowMs - this.longQrvExpiryMs;
    const tracked = [];

    for (let station of trackerState.tracked) {
      let call = station.call;
      const i2 = call.indexOf("-");
      if (i2 !== -1 && i2 > 0 && i2 >= call.length - 3) {
        call = call.slice(0, i2);
      }
      const base = call.trim().toUpperCase();

      if (this.bannedAPRSStations.includes(base) || (station.mom - station.mom0) > this.trackedLifetimeMs) {
        if (station.mom < duetime7h) {
          changed = true;
          continue;
        }
      } else {
        if (station.mom < duetime30) {
          changed = true;
          continue;
        }
      }

      const filter = this.bannedAPRSTrackStations.includes(base);
      const positions = Array.isArray(station.pos) ? station.pos.slice() : [];

      for (let i3 = positions.length - 2; i3 >= 0; i3--) {
        const pos = positions[i3];
        if (filter ||
          isNorthSeaRestrictedArea(Number(pos.lat ?? 0), Number(pos.lon ?? 0)) ||
          Number(pos.mom ?? 0) < duetime60) {
          positions.splice(i3, 1);
          changed = true;
        }
      }

      station = { ...station, pos: positions };

      const beforeCount = station.pos.length;
      station = this.sanitizeTrack(station);
      if (station.pos.length !== beforeCount) changed = true;
      tracked.push(station);
    }

    trackerState.tracked = tracked;
    return changed;
  }

  buildSnapshot(trackerState, nowMs) {
    const qrvList = new Map();

    for (const [repeater, stations] of Object.entries(trackerState.qrv ?? {})) {
      for (const station of stations) {
        const base = upperCallsignNoSsid(station.call);
        if (this.bannedAPRSStations.includes(base)) continue;
        if (station.mom < nowMs - this.stationExpiryMs) continue;
        if ((station.mom - station.mom0) >= this.trackedLifetimeMs) continue;
        const key = repeater + "|" + String(station.call).toUpperCase();
        qrvList.set(key, {
          call: station.call,
          mom: station.mom,
          mom0: station.mom0,
          repeater
        });
      }
    }

    const trackedList = [];
    for (const station of trackerState.tracked) {
      let call = station.call;
      const i2 = call.indexOf("-");
      if (i2 !== -1 && i2 > 0 && i2 >= call.length - 3) {
        call = call.slice(0, i2);
      }
      const base = call.trim().toUpperCase();

      if (this.bannedAPRSStations.includes(base) ||
        this.bannedAPRSTrackStations.includes(base)) {
        continue;
      }

      let filtered = false;
      for (const position of station.pos ?? []) {
        if (isNorthSeaRestrictedArea(position.lat, position.lon)) {
          filtered = true;
          break;
        }
      }

      if (filtered) continue;
      if (station.mom < nowMs - this.stationExpiryMs) continue;
      if ((station.mom - station.mom0) >= this.trackedLifetimeMs) continue;
      trackedList.push(this.sanitizeTrack(station));
    }

    return {
      event: "Proxy:stationList",
      echolinkList: Array.isArray(trackerState.echolink) ? [...trackerState.echolink] : [],
      aprsQrvList: Array.from(qrvList.values()),
      aprsTrackedList: trackedList
    };
  }

  sanitizeTrack(station) {
    const positions = Array.isArray(station.pos) ? station.pos.slice() : [];
    let result = { ...station, pos: positions };
    if (positions.length <= 1) return result;

    const last = positions[positions.length - 1];
    if (!PositionPacket.isMobileTrackCode(Number(last.symC ?? 0), Boolean(last.symA ?? false))) {
      result.pos = [last];
      return result;
    }

    let start = positions.length - 1;
    while (start > 0 && sameSymbolType(positions[start - 1], last)) {
      start--;
    }
    if (start > 0) {
      result.pos = positions.slice(start);
    }
    if (this.maxWaypointJumpMeters > 0 && result.pos.length > 1) {
      let lastJumpIndex = 0;
      for (let index = 1; index < result.pos.length; index++) {
        const previous = result.pos[index - 1];
        const current = result.pos[index];
        if (distanceMetersBetween(previous.lat, previous.lon, current.lat, current.lon) >
          this.maxWaypointJumpMeters) {
          lastJumpIndex = index;
        }
      }
      if (lastJumpIndex > 0) {
        result.pos = result.pos.slice(lastJumpIndex);
      }
    }
    if (result.pos.length > this.maxTrackPositions) {
      result.pos = result.pos.slice(-this.maxTrackPositions);
    }
    return result;
  }
}

function normalizeBannedList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => String(entry).trim().toUpperCase());
}

function matchesQrRule(rule, line, lowerLine, callsign) {
  let excludeCallsigns = rule.excludeCallsigns ?? null;
  if (!excludeCallsigns && rule.excludeCallsign !== undefined) {
    excludeCallsigns = [rule.excludeCallsign];
  }
  excludeCallsigns = excludeCallsigns ?? [];

  const lowerCallsign = callsign.toLowerCase();
  for (const excludeCallsign of excludeCallsigns) {
    const exclude = String(excludeCallsign ?? "");
    if (exclude !== "" && lowerCallsign.includes(exclude.toLowerCase())) {
      return false;
    }
  }

  let matches = false;
  const frequency = String(rule.frequency ?? "");
  const required = Array.isArray(rule.required) ? rule.required : [];
  const forbidden = Array.isArray(rule.forbidden) ? rule.forbidden : [];
  const alternate = Array.isArray(rule.alternate) ? rule.alternate : [];

  if (frequency !== "" && lowerLine.includes(frequency.toLowerCase())) {
    matches = true;
    for (const needle of required) {
      if (!lowerLine.includes(String(needle).toLowerCase())) {
        matches = false;
        break;
      }
    }
    for (const needle of forbidden) {
      if (lowerLine.includes(String(needle).toLowerCase())) {
        matches = false;
        break;
      }
    }
  }

  if (!matches) {
    for (const needle of alternate) {
      if (lowerLine.includes(String(needle).toLowerCase())) {
        matches = true;
        break;
      }
    }
  }

  return matches;
}

function isQrvStation(trackerState, callsign) {
  const upper = String(callsign).toUpperCase();
  for (const stations of Object.values(trackerState.qrv ?? {})) {
    for (const qrvStation of stations) {
      if (String(qrvStation.call).toUpperCase() === upper) return true;
    }
  }
  return false;
}

function updateQrvStation(stations, callsign, nowMs, remove, bannedAPRSStations, trackedLifetimeMs) {
  const upper = callsign.toUpperCase();
  if (bannedAPRSStations.includes(upperCallsignNoSsid(callsign))) {
    return false;
  }

  for (let i = stations.length - 1; i >= 0; i--) {
    const station = stations[i];
    if (String(station.call).toUpperCase() === upper) {
      station.call = upper;
      station.mom = nowMs;
      stations.splice(i, 1);
      const tooOldToDelete = (station.mom - station.mom0) > trackedLifetimeMs;

      if (!remove || tooOldToDelete) {
        stations.push(station);
        return !tooOldToDelete;
      }

      return !tooOldToDelete;
    }
  }

  if (!remove) {
    stations.push({ call: upper, mom: nowMs, mom0: nowMs });
    return true;
  }

  return false;
}

function updateTrackedStationPositions(
  list,
  callsign,
  newPosition,
  nowMs,
  isMobileTrack,
  trackedLifetimeMs,
  maxTrackPositions,
  minimumWaypointChangeMeters,
  waypointAppendDistanceMeters,
  maxWaypointJumpMeters
) {
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].call !== callsign) continue;

    const station = list[i];
    let positions = Array.isArray(station.pos) ? station.pos : [];
    if (positions.length === 0) continue;
    let last = positions[positions.length - 1];
    if (!sameSymbolType(last, newPosition)) continue;

    station.mom = nowMs;

    if (isNorthSeaRestrictedArea(newPosition.lat, newPosition.lon)) {
      return { updated: false, reset: false };
    }

    const filtered = positions.filter((position) => sameSymbolType(position, newPosition));
    if (filtered.length !== positions.length) {
      positions = filtered;
      station.pos = positions;
    }

    if (!isMobileTrack) {
      positions = [newPosition];
      station.pos = positions;
      return {
        updated: (station.mom - station.mom0) < trackedLifetimeMs,
        reset: true
      };
    }

    const distanceMeters = distanceMetersBetween(last.lat, last.lon, newPosition.lat, newPosition.lon);
    if (maxWaypointJumpMeters > 0 && distanceMeters > maxWaypointJumpMeters) {
      station.pos = [newPosition];
      return {
        updated: (station.mom - station.mom0) < trackedLifetimeMs,
        reset: true
      };
    }

    const durationSeconds = (newPosition.mom - last.mom) / 1000.0;

    if (durationSeconds > 0.0) {
      const speedKmh = (distanceMeters / durationSeconds) * 3.6;
      if (speedKmh > 1600.0) {
        return { updated: false, reset: false };
      }
    }

    let append = distanceMeters >= waypointAppendDistanceMeters;
    if (!append && distanceMeters >= minimumWaypointChangeMeters && positions.length === 1) {
      append = true;
    }
    if (!append && distanceMeters >= minimumWaypointChangeMeters && positions.length >= 2) {
      const beforeLast = positions[positions.length - 2];
      append = distanceMetersBetween(beforeLast.lat, beforeLast.lon, newPosition.lat, newPosition.lon) >= waypointAppendDistanceMeters;
    }

    if (append) {
      positions.push(newPosition);
    } else {
      positions[positions.length - 1] = { ...newPosition, repl: false };
      newPosition.repl = true;
    }
    station.pos = positions;

    if (positions.length > maxTrackPositions) {
      station.pos = positions.slice(-maxTrackPositions);
    }

    return {
      updated: (station.mom - station.mom0) < trackedLifetimeMs,
      reset: false
    };
  }

  list.push({
    call: callsign,
    mom: nowMs,
    mom0: nowMs,
    pos: [newPosition]
  });
  return { updated: true, reset: false };
}

function sameSymbolType(first, second) {
  return Boolean(first.symA ?? false) === Boolean(second.symA ?? false) &&
    Number(first.symC ?? 0) === Number(second.symC ?? 0) &&
    (first.symO ?? null) === (second.symO ?? null);
}

function upperCallsignNoSsid(callsign) {
  callsign = String(callsign).trim().toUpperCase();
  const dash = callsign.indexOf("-");
  if (dash !== -1 && dash > 0 && dash >= callsign.length - 3) {
    return callsign.slice(0, dash);
  }
  return callsign;
}

function isNorthSeaRestrictedArea(lat, lon) {
  return lat > 51.7120 && lat < 52.975820 && lon > 2.435 && lon < 3.6715;
}

function distanceMetersBetween(lat1, lon1, lat2, lon2) {
  const radius = 6371000.0;
  const dLat = degreesToRadians(lat2 - lat1);
  const dLon = degreesToRadians(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(degreesToRadians(lat1)) * Math.cos(degreesToRadians(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * radius * Math.asin(Math.min(1.0, Math.sqrt(a)));
}

function degreesToRadians(degrees) {
  return degrees * (Math.PI / 180.0);
}

function nonNegativeNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
