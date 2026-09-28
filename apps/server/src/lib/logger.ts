import pino from "pino";

const isDev = process.env.NODE_ENV !== "production";
const level = process.env.LOG_LEVEL || (isDev ? "debug" : "info");

const root = pino({
  level,
  ...(isDev
    ? {
        transport: {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "HH:MM:ss.l",
            ignore: "pid,hostname",
          },
        },
      }
    : {
        transport: {
          targets: [
            { target: "pino/file", options: { destination: 1 } },
            {
              target: "pino-roll",
              options: {
                file: "logs/app.log",
                frequency: "daily",
                mkdir: true,
                size: "10m",
              },
            },
          ],
        },
      }),
});

export const logger = root;

export function createChildLogger(name: string) {
  return root.child({ module: name });
}
