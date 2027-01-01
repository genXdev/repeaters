export class SseParser {
  constructor() {
    this.buffer = "";
    this.eventName = "";
    this.dataLines = [];
    this.eventId = null;
    this.lastEventId = null;
    this.retry = null;
  }

  feed(text, onEvent) {
    if (!text) return;
    this.buffer += text;

    let start = 0;
    for (let i = 0; i < this.buffer.length; i++) {
      const character = this.buffer[i];
      if (character !== "\n" && character !== "\r") continue;

      if (character === "\r" && i === this.buffer.length - 1) {
        break;
      }

      const line = this.buffer.slice(start, i);
      if (character === "\r" && this.buffer[i + 1] === "\n") {
        i++;
      }
      start = i + 1;
      this.processLine(line, onEvent);
    }

    this.buffer = this.buffer.slice(start);
  }

  processLine(line, onEvent) {
    if (line === "") {
      this.dispatch(onEvent);
      return;
    }

    if (line.startsWith(":")) {
      return;
    }

    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    switch (field) {
      case "data":
        this.dataLines.push(value);
        break;
      case "event":
        this.eventName = value;
        break;
      case "id":
        if (!value.includes("\u0000")) {
          this.eventId = value;
          this.lastEventId = value;
        }
        break;
      case "retry":
        if (/^\d+$/.test(value)) {
          this.retry = parseInt(value, 10);
        }
        break;
    }
  }

  dispatch(onEvent) {
    if (this.dataLines.length > 0) {
      const event = { data: this.dataLines.join("\n") };
      if (this.eventName !== "") event.event = this.eventName;
      if (this.eventId !== null) event.id = this.eventId;
      onEvent(event);
    }

    this.eventName = "";
    this.dataLines = [];
    this.eventId = null;
  }
}

export function formatSseData(data) {
  return "data: " + data + "\n\n";
}

export function formatSseEvent(id, data) {
  return "id: " + id + "\ndata: " + data + "\n\n";
}

export function formatSseComment(text) {
  return ": " + text + "\n\n";
}
