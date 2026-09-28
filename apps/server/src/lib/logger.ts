import pino from "pino";
import pretty from "pino-pretty";

const isDev = process.env.NODE_ENV !== "production";
const level = process.env.LOG_LEVEL || (isDev ? "debug" : "info");

export interface LogEntry {
  /** Stable monotonically increasing id, unique within the process lifetime. */
  id: number;
  time: string;
  level: string;
  module?: string;
  msg?: string;
  data?: Record<string, unknown>;
}

const LEVEL_NAMES: Record<number, string> = {
  10: "trace",
  20: "debug",
  30: "info",
  40: "warn",
  50: "error",
  60: "fatal",
};

const MAX_BUFFER_SIZE = 500;
const IGNORED_KEYS = new Set([
  "level",
  "time",
  "pid",
  "hostname",
  "module",
  "msg",
]);

/**
 * In-memory ring buffer stream so recent logs can be queried via /api/logs
 */
class MemoryLogStream implements pino.DestinationStream {
  private buffer: LogEntry[] = [];
  private seq = 0;

  write(line: string) {
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      const data = Object.fromEntries(
        Object.entries(obj).filter(([k]) => !IGNORED_KEYS.has(k))
      );
      this.buffer.push({
        id: this.seq++,
        time: new Date(obj.time as number).toISOString(),
        level: LEVEL_NAMES[obj.level as number] || String(obj.level),
        module: obj.module as string | undefined,
        msg: obj.msg as string | undefined,
        ...(Object.keys(data).length > 0 ? { data } : {}),
      });
      if (this.buffer.length > MAX_BUFFER_SIZE) {
        this.buffer.shift();
      }
    } catch {
      // ignore malformed lines
    }
  }

  get(limit?: number) {
    return limit && limit > 0 ? this.buffer.slice(-limit) : [...this.buffer];
  }
}

const memoryStream = new MemoryLogStream();

async function buildLogger() {
  const streams: pino.StreamEntry[] = [
    ...(isDev
      ? [
          {
            stream: pretty({
              colorize: true,
              translateTime: "HH:MM:ss.l",
              ignore: "pid,hostname",
            }),
          },
        ]
      : [{ stream: process.stdout }]),
    { stream: memoryStream },
  ];

  if (!isDev) {
    const { default: roll } = await import("pino-roll");
    streams.push({
      stream: await roll({
        file: "logs/app.log",
        frequency: "daily",
        mkdir: true,
        size: "10m",
      }),
    });
  }

  return pino({ level }, pino.multistream(streams));
}

const root = await buildLogger();

export function getRecentLogs(limit?: number) {
  return memoryStream.get(limit);
}

export const logger = root;

export function createChildLogger(name: string) {
  return root.child({ module: name });
}
