export const AprsPacketTypes = Object.freeze({
  Unknown: 0,
  Deprecated: 1,
  Unsupported: 2,
  Position: 3,
  InvalidPosition: 4
});

class FormatException extends Error {
}

class WayToUnprecise extends Error {
}

export class PositionPacket {
  constructor() {
    this.Station = "";
    this.Mom = 0.0;
    this.Lat = 0.0;
    this.Lon = 0.0;
    this.Prc = -1.0;
    this.SymC = 0;
    this.SymA = false;
    this.SymO = null;
    this.Alt = null;
    this.Crs = null;
    this.Spd = null;
    this.Cmt = null;
  }

  isMobileStation() {
    return (this.SymA && AlternateMobileSymbols.includes(this.SymC)) ||
      (!this.SymA && PrimaryMobileSymbols.includes(this.SymC));
  }

  isMobileTrackSymbol() {
    return PositionPacket.isMobileTrackCode(this.SymC, this.SymA);
  }

  static isMobileTrackCode(symbolCode, isAlternateSymbolTable) {
    return isAlternateSymbolTable
      ? AlternateTrackSymbols.includes(symbolCode)
      : PrimaryTrackSymbols.includes(symbolCode);
  }
}

const AlternateMobileSymbols = [29, 45, 49, 50, 72, 73, 82, 83, 85, 61, 74, 58, 62, 64, 77];
const PrimaryMobileSymbols = [0, 3, 6, 7, 8, 9, 10, 11, 25, 26, 27, 28, 29, 31, 33, 34, 36, 37, 46, 47, 51, 52, 54, 55, 57, 58, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 72, 77, 73, 79, 82, 83, 84, 85];
const AlternateTrackSymbols = [29, 58, 61, 74, 82, 84, 85];
const PrimaryTrackSymbols = [0, 6, 9, 25, 27, 28, 29, 34, 46, 47, 52, 53, 55, 56, 58, 61, 64, 65, 67, 68, 69, 71, 73, 74, 79, 82, 84, 85];
const OverlayableAlternateSymbolCodes = [2, 5, 15, 29, 32, 54, 61, 62, 64, 66, 77, 82, 84, 85, 89];

export class PacketDecoder {

  static decodePacket(packetWithAddressHeader) {
    try {
      const idxEnd = packetWithAddressHeader.indexOf(":");
      if (idxEnd !== -1 && idxEnd > 0) {
        const idx = packetWithAddressHeader.indexOf(">");
        if (idx === -1) return { type: AprsPacketTypes.Unknown, packet: null };

        const fromAddress = packetWithAddressHeader.slice(0, idx);
        let cursor = idx + 1;

        let idxNext = packetWithAddressHeader.indexOf(",", cursor);
        if (idxNext === -1) idxNext = idxEnd;

        const toAddress = packetWithAddressHeader.slice(cursor, idxNext);
        let digipeaters = "";

        if (idxNext !== idxEnd) {
          cursor = idxNext + 1;
          digipeaters = packetWithAddressHeader.slice(cursor, idxEnd);
        }

        return PacketDecoder.decodePacketParts(
          fromAddress,
          toAddress,
          digipeaters,
          packetWithAddressHeader.slice(idxEnd + 1));
      }
    } catch (error) {
    }

    return { type: AprsPacketTypes.Unknown, packet: null };
  }

  static decodePacketParts(fromAddress, toAddress, digipeaters, packet) {
    try {
      if (packet.trim() !== "") {
        const first = packet[0];
        switch (first) {
          case "!":
          case "=":
          case "/":
          case "@":
          case "'":
          case "`":
            return PacketDecoder.decodePositionPacket(fromAddress, toAddress, packet);
        }
      }
    } catch (error) {
    }

    return { type: AprsPacketTypes.Unknown, packet: null };
  }

  static decodePositionPacket(fromAddress, toAddress, packet) {
    try {
      if (packet.length > 1) {
        const first = packet[0];
        const isMicE = first === "'" || first === "`";

        if (isMicE) {
          return PacketDecoder.decodeMicEPositionPacket(fromAddress, toAddress, packet);
        }

        const isCompressed = !"0123456789".includes(packet[1]);

        if (isCompressed && packet.length >= 14) {
          return PacketDecoder.decodeCompressedPositionPacket(fromAddress, packet);
        }

        if (!isCompressed && packet.length >= 25) {
          return PacketDecoder.decodeUncompressedPositionPacket(fromAddress, packet);
        }
      }
    } catch (error) {
    }

    return { type: AprsPacketTypes.InvalidPosition, packet: null };
  }

  // Mic-E positions

  static decodeMicEPositionPacket(fromAddress, toAddress, packet) {
    if (packet.length < 9) {
      return { type: AprsPacketTypes.InvalidPosition, packet: null };
    }

    const symbol = getMicESymbol(packet);
    const precision = -1.0;
    const latitude = getMicELatitude(toAddress, packet, precision);
    const longitude = getMicELongitude(toAddress, packet, precision);
    const comment = getMicEComment(packet);

    const position = new PositionPacket();
    position.Station = fromAddress;
    position.Lat = latitude;
    position.Lon = longitude;
    position.Prc = precision;
    position.Mom = Date.now();
    position.SymC = symbol.symbolCode;
    position.SymA = symbol.isAlternateSymbolTable;
    position.SymO = symbol.overlayCode;
    position.Alt = getUncompressedAltitude(comment);
    position.Crs = getMicECourse(packet);
    position.Spd = getMicESpeed(packet);
    position.Cmt = comment.trim();

    return { type: AprsPacketTypes.Position, packet: position };
  }

  // Uncompressed positions

  static decodeUncompressedPositionPacket(fromAddress, packet) {
    const hasTimestamp = packet[0] === "/" || packet[0] === "@";
    const symbol = getUnCompressedSymbol(packet, hasTimestamp);

    const precision = -1.0;
    const latitude = getUncompressedLatitude(packet, hasTimestamp, precision);
    const longitude = getUncompressedLongitude(packet, hasTimestamp, precision);
    let comment = getUnCompressedComment(hasTimestamp, packet);

    const position = new PositionPacket();
    position.Station = fromAddress;
    position.Lat = latitude;
    position.Lon = longitude;
    position.Prc = precision;
    position.Mom = hasTimestamp ? getUncompressedTimestamp(packet) : Date.now();
    position.SymC = symbol.symbolCode;
    position.SymA = symbol.isAlternateSymbolTable;
    position.SymO = symbol.overlayCode;
    position.Alt = getUncompressedAltitude(comment, (value) => { comment = value; });
    position.Crs = getUncompressedCourse(comment);
    position.Spd = getUncompressedSpeed(comment, (value) => { comment = value; });
    position.Cmt = comment.trim();

    return { type: AprsPacketTypes.Position, packet: position };
  }

  // Compressed positions

  static decodeCompressedPositionPacket(fromAddress, packet) {
    const c = min33(charAt(packet, 11));
    const s = min33(charAt(packet, 12));
    const t = min33(charAt(packet, 13));
    const hasAltitude = (t & 16) === 16;
    const hasCourseAndSpeed = !hasAltitude && c < 90;
    const symbol = getCompressedSymbol(packet);
    let comment = getCompressedComment(packet);

    const position = new PositionPacket();
    position.Station = fromAddress;
    position.Lat = getCompressedLatitude(packet);
    position.Lon = getCompressedLongitude(packet);
    position.Mom = Date.now();
    position.Prc = 0.12192;
    position.SymC = symbol.symbolCode;
    position.SymA = symbol.isAlternateSymbolTable;
    position.SymO = symbol.overlayCode;
    position.Alt = hasAltitude
      ? getCompressedAltitude(c, s)
      : getUncompressedAltitude(comment, (value) => { comment = value; });
    position.Crs = hasCourseAndSpeed
      ? getCompressedCourse(c)
      : getUncompressedCourse(comment);
    position.Spd = hasCourseAndSpeed
      ? getCompressedSpeed(s)
      : getUncompressedSpeed(comment, (value) => { comment = value; });
    position.Cmt = comment.trim();

    return { type: AprsPacketTypes.Position, packet: position };
  }
}

function getMicESpeed(packet) {
  const sp = min28(packet[4]);
  const dc = min28(packet[5]);

  const speedInTensOfKnots = sp;
  const unitOfSpeed = dc / 10.0;
  let speed = speedInTensOfKnots * unitOfSpeed;
  if (speed >= 800) speed -= 800.0;

  return roundHalfEven(speed * 1.852, 1);
}

function getMicECourse(packet) {
  const dc = min28(packet[5]);
  const se = min28(packet[6]);

  const courseInHundredsOfDegrees = (dc % 10) / 100.0;
  let course = se + courseInHundredsOfDegrees;
  if (course >= 400) course -= 400.0;

  return roundHalfEven(course, 1);
}

function getMicEComment(packet) {
  const offset = 9;

  if (offset >= packet.length - 1) {
    return "";
  }

  let comment = packet.slice(offset);

  if (comment.startsWith("[")) {
    const i = comment.indexOf("]");
    if (i !== -1 && i > 0) {
      if (i < comment.length - 1) {
        comment = comment.slice(i + 1);
      } else {
        comment = "";
      }
    }
  }

  return comment;
}

function getMicELongitude(toAddress, packet, precision) {
  const offset = charIndex("PQRSTUVWXYZ", charAt(toAddress, 4)) >= 0 ? 100.0 : 0.0;
  const direction = charIndex("PQRSTUVWXYZ", charAt(toAddress, 5)) >= 0 ? -1.0 : 1.0;
  let degrees = min28(charAt(packet, 1)) + offset;
  if (degrees >= 180 && degrees <= 189) {
    degrees -= 80.0;
  } else if (degrees >= 190 && degrees <= 199) {
    degrees -= 190.0;
  }

  let minutes = min28(charAt(packet, 2));
  if (minutes >= 60) minutes -= 60.0;

  const seconds = min28(charAt(packet, 3)) / 100.0;

  return convertDegreeAngleToDouble(degrees, minutes + seconds, 0) * direction;
}

function getMicELatDigit(character) {
  const o = character.charCodeAt(0);
  if (o >= 48 && o <= 57) return character;
  if (o >= 65 && o <= 74) return String.fromCharCode(48 + (o - 65));
  if (o >= 80 && o <= 89) return String.fromCharCode(48 + (o - 80));
  return " ";
}

function getMicELatitude(toAddress, packet, precision) {
  let sb = getMicELatDigit(charAt(toAddress, 0)) + getMicELatDigit(charAt(toAddress, 1));
  const degrees = parseDouble(sb);

  sb = getMicELatDigit(charAt(toAddress, 2)) + getMicELatDigit(charAt(toAddress, 3));
  const minutes = parseDouble(sb);

  sb = getMicELatDigit(charAt(toAddress, 4)) + getMicELatDigit(charAt(toAddress, 5));
  const seconds = parseDouble(sb) / 100.0;

  const direction = charIndex("0123456789L", charAt(toAddress, 3)) >= 0 ? -1.0 : 1.0;

  return convertDegreeAngleToDouble(degrees, minutes + seconds, 0) * direction;
}

function getMicESymbol(packet) {
  const tableChar = charAt(packet, 8);
  const isAlternateSymbolTable = tableChar !== "/";
  const symbolCode = min33(charAt(packet, 7));
  let overlayCode = null;

  if (!isAlternateSymbolTable) return { symbolCode, isAlternateSymbolTable, overlayCode };

  if (tableChar !== "\\") {
    overlayCode = tableChar;
    return { symbolCode, isAlternateSymbolTable, overlayCode };
  }

  if (OverlayableAlternateSymbolCodes.includes(symbolCode)) {
    overlayCode = getUnCompressedCommentSymbolCode(9, packet);
  }

  return { symbolCode, isAlternateSymbolTable, overlayCode };
}

function getUnCompressedSymbol(packet, hasTimestamp) {
  const hasLongtimeStamp = hasTimestamp && charIndex("01234567890", charAt(packet, 7)) >= 0;
  const offset = hasTimestamp ? (hasLongtimeStamp ? 17 : 16) : 9;

  const tableChar = charAt(packet, offset);
  const isAlternateSymbolTable = tableChar !== "/";
  const symbolCode = min33(charAt(packet, offset + 10));
  let overlayCode = null;

  if (!isAlternateSymbolTable) return { symbolCode, isAlternateSymbolTable, overlayCode };

  if (tableChar !== "\\") {
    overlayCode = tableChar;
    return { symbolCode, isAlternateSymbolTable, overlayCode };
  }

  if (OverlayableAlternateSymbolCodes.includes(symbolCode)) {
    overlayCode = getUnCompressedCommentSymbolCode(offset + 11, packet);
  }

  return { symbolCode, isAlternateSymbolTable, overlayCode };
}

function getUnCompressedCommentSymbolCode(offset, packet) {
  if (offset >= packet.length - 1) {
    return null;
  }

  const comment = packet.slice(offset);

  if (comment.startsWith("[")) {
    const i = comment.indexOf("]");
    if (i !== -1 && i > 0) {
      return comment.slice(1, i);
    }
  }

  return null;
}

function getUnCompressedComment(hasTimestamp, packet) {
  const hasLongtimeStamp = hasTimestamp && charIndex("01234567890", charAt(packet, 7)) >= 0;
  const offset = hasTimestamp ? (hasLongtimeStamp ? 28 : 27) : 20;

  if (offset >= packet.length - 1) {
    return "";
  }

  let comment = packet.slice(offset);

  if (comment.startsWith("[")) {
    const i = comment.indexOf("]");
    if (i !== -1 && i > 0) {
      if (i < comment.length - 1) {
        comment = comment.slice(i + 1);
      } else {
        comment = "";
      }
    }
  }

  return comment;
}

function getUncompressedSpeed(comment, setComment) {
  if (comment.length >= 7 && comment[3] === "/") {
    const parsed = tryParseDouble(comment.slice(4, 7));
    if (parsed.success) {
      if (comment.length > 7) {
        setComment(comment.slice(7));
      } else {
        setComment("");
      }

      return roundHalfEven(parsed.value * 1.852, 1);
    }
  }

  return null;
}

function getUncompressedCourse(comment) {
  if (comment.length >= 7 && comment[3] === "/") {
    const parsed = tryParseDouble(comment.slice(0, 3));
    if (parsed.success) {
      return roundHalfEven(parsed.value, 1);
    }
  }

  return null;
}

function getUncompressedAltitude(comment, setComment) {
  const i = comment.indexOf("/A=");
  if (i !== -1 && (i + 9 <= comment.length)) {
    const digits = comment.slice(i + 3, i + 9);
    if (digits.length === 6 && /^\d{6}$/.test(digits)) {
      const feet = parseInt(digits, 10);
      const meters = roundHalfEven(feet * 0.3048, 1);
      if (meters >= -500.0 && meters <= 30000.0) {
        setComment(comment.slice(0, i) + comment.slice(i + 9));
        return meters;
      }
    }
  }

  return null;
}

function getUncompressedTimestamp(packet) {
  const day = parseInt(packet.slice(1, 3), 10);

  switch (packet[7]) {
    case "z":
    case "/": {
      const hour = parseInt(packet.slice(3, 5), 10);
      const minute = parseInt(packet.slice(5, 7), 10);
      if (!(day >= 1 && day <= 31) || hour > 23 || minute > 59) {
        return Date.now();
      }
      const now = new Date();
      const date = resolveDayOfMonth(now, day, hour, minute);
      return date.getTime();
    }

    case "h": {
      const hour = parseInt(packet.slice(1, 3), 10);
      const minute = parseInt(packet.slice(3, 5), 10);
      const second = parseInt(packet.slice(5, 7), 10);
      if (hour > 23 || minute > 59 || second > 59) {
        return Date.now();
      }
      const nowZ = new Date();
      const date = new Date(nowZ.getTime());
      date.setUTCHours(hour, minute, second, 0);
      if (date.getTime() > nowZ.getTime() + 300000) {
        date.setUTCDate(date.getUTCDate() - 1);
      }
      return date.getTime();
    }

    default: {
      if (charIndex("01234567890", packet[7]) >= 0) {
        const nowZ3 = new Date();
        const month = parseInt(packet.slice(1, 3), 10);
        const dayOfMonth = parseInt(packet.slice(3, 5), 10);
        const hour = parseInt(packet.slice(5, 7), 10);
        const minute = parseInt(packet.slice(7, 9), 10);
        const year = nowZ3.getUTCFullYear();
        if (!checkDate(month, dayOfMonth, year) || hour > 23 || minute > 59) {
          return Date.now();
        }
        const date = new Date(Date.UTC(year, month - 1, dayOfMonth, hour, minute, 0, 0));
        if (date.getTime() > nowZ3.getTime() + 300000) {
          date.setUTCDate(date.getUTCDate() - 1);
        }
        return date.getTime();
      }
      return Date.now();
    }
  }
}

function resolveDayOfMonth(now, day, hour, minute) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const base = new Date(now.getTime());
  base.setUTCHours(hour, minute, 0, 0);
  const candidates = [];

  for (const monthOffset of [-1, 0, 1]) {
    const monthStart = new Date(Date.UTC(year, month - 1 + monthOffset, 1, hour, minute, 0, 0));
    const candidate = new Date(monthStart.getTime());
    candidate.setUTCDate(candidate.getUTCDate() + (day - 1));
    if (candidate.getUTCDate() === day) {
      candidates.push(candidate);
    }
  }

  if (candidates.length === 0) {
    return base;
  }

  candidates.sort((a, b) =>
    Math.abs(a.getTime() - base.getTime()) - Math.abs(b.getTime() - base.getTime()));

  return candidates[0];
}

function getUncompressedLongitude(packet, hasTimestamp, precision) {
  const hasLongtimeStamp = hasTimestamp && charIndex("01234567890", charAt(packet, 7)) >= 0;
  const offset = hasTimestamp ? (hasLongtimeStamp ? 18 : 17) : 10;
  const direction = charAt(packet, offset + 8) === "W" ? -1.0 : 1.0;
  let nrOfSpaces = 0;
  for (let i = offset; i < offset + 8; i++) {
    if (charAt(packet, i) === " ") nrOfSpaces++;
  }
  if (nrOfSpaces > 1) throw new WayToUnprecise();
  const longitudeStr = packet.slice(offset, offset + 8).replace(/ /g, "0");
  return convertDegreeAngleToDouble(
    parseDouble(longitudeStr.slice(0, 3)),
    parseDouble(longitudeStr.slice(3, 5)) + (parseDouble(longitudeStr.slice(6, 8)) / 100.0),
    0
  ) * direction;
}

function getUncompressedLatitude(packet, hasTimestamp, precision) {
  const hasLongtimeStamp = hasTimestamp && charIndex("01234567890", charAt(packet, 7)) >= 0;
  const offset = hasTimestamp ? (hasLongtimeStamp ? 9 : 8) : 1;
  const direction = charAt(packet, offset + 7) === "S" ? -1.0 : 1.0;
  let nrOfSpaces = 0;
  for (let i = offset; i < offset + 7; i++) {
    if (charAt(packet, i) === " ") nrOfSpaces++;
  }
  if (nrOfSpaces > 1) throw new WayToUnprecise();
  const latitudeStr = packet.slice(offset, offset + 7).replace(/ /g, "0");
  return convertDegreeAngleToDouble(
    parseDouble(latitudeStr.slice(0, 2)),
    parseDouble(latitudeStr.slice(2, 4)) + (parseDouble(latitudeStr.slice(5, 7)) / 100.0),
    0
  ) * direction;
}

function getCompressedCourse(c) {
  return roundHalfEven(c * 4.0, 1);
}

function getCompressedSpeed(s) {
  return roundHalfEven(Math.pow(1.08, s) * 1.852, 1);
}

function getCompressedComment(packet) {
  if (packet.length < 15) {
    return "";
  }

  let comment = packet.slice(14);

  if (comment.startsWith("[")) {
    const i = comment.indexOf("]");
    if (i !== -1 && i > 0) {
      if (i < comment.length - 1) {
        comment = comment.slice(i + 1);
      } else {
        comment = "";
      }
    }
  }

  return comment;
}

function getCompressedCommentSymbolCode(packet) {
  if (packet.length < 26) {
    return null;
  }

  const comment = packet.slice(25);

  if (comment.startsWith("[")) {
    const i = comment.indexOf("]");
    if (i !== -1 && i > 0) {
      return comment.slice(1, i);
    }
  }

  return null;
}

function getCompressedSymbol(packet) {
  const tableChar = charAt(packet, 1);
  const isAlternateSymbolTable = tableChar !== "/";
  const symbolCode = min33(charAt(packet, 10));
  let overlayCode = null;

  if (!isAlternateSymbolTable) return { symbolCode, isAlternateSymbolTable, overlayCode };

  if (tableChar !== "\\") {
    overlayCode = tableChar;
    return { symbolCode, isAlternateSymbolTable, overlayCode };
  }

  if (OverlayableAlternateSymbolCodes.includes(symbolCode)) {
    overlayCode = getCompressedCommentSymbolCode(packet);
  }

  return { symbolCode, isAlternateSymbolTable, overlayCode };
}

function getCompressedAltitude(c, s) {
  return roundHalfEven(Math.pow(1.002, (c * 91) + s) * 0.3048, 1);
}

function getCompressedLatitude(packet) {
  const y1 = min33(charAt(packet, 2));
  const y2 = min33(charAt(packet, 3));
  const y3 = min33(charAt(packet, 4));
  const y4 = min33(charAt(packet, 5));

  return roundHalfEven(90.0 - ((((y1 * 91 + y2) * 91 + y3) * 91 + y4) / 380926.0), 9);
}

function getCompressedLongitude(packet) {
  const y1 = min33(charAt(packet, 6));
  const y2 = min33(charAt(packet, 7));
  const y3 = min33(charAt(packet, 8));
  const y4 = min33(charAt(packet, 9));

  return roundHalfEven(-180.0 + ((((y1 * 91 + y2) * 91 + y3) * 91 + y4) / 190463.0), 9);
}

function min33(character) {
  const v = character.charCodeAt(0) - 33;
  if (v >= 0 && v < 256) return v;
  return 255;
}

function min28(character) {
  const v = character.charCodeAt(0) - 28;
  if (v >= 0 && v < 256) return v;
  return 255;
}

function convertDegreeAngleToDouble(degrees, minutes, seconds) {
  return roundHalfEven(
    degrees + (minutes > 0 ? minutes / 60.0 : 0) + (seconds > 0 ? seconds / 3600.0 : 0),
    9
  );
}

function charAt(value, index) {
  if (index < 0 || index >= value.length) {
    throw new RangeError("Index out of range");
  }
  return value[index];
}

function charIndex(haystack, needle) {
  if (needle === "") return -1;
  return haystack.indexOf(needle);
}

function tryParseDouble(value) {
  const trimmed = value.trim();
  if (trimmed === "") return { success: false, value: null };
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return { success: false, value: null };
  }
  return { success: true, value: parseFloat(trimmed) };
}

function parseDouble(value) {
  const parsed = tryParseDouble(value);
  if (!parsed.success) {
    throw new FormatException("Input string was not in a correct format: " + value);
  }
  return parsed.value;
}

function checkDate(month, day, year) {
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

export function roundHalfEven(value, digits) {
  if (!Number.isFinite(value)) return value;
  const factor = Math.pow(10, digits);
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let rounded;
  if (diff > 0.5) {
    rounded = floor + 1;
  } else if (diff < 0.5) {
    rounded = floor;
  } else {
    rounded = (floor % 2 === 0) ? floor : floor + 1;
  }
  return rounded / factor;
}
