declare module "pino-roll" {
  import type { SonicBoom } from "sonic-boom";

  interface RollOptions {
    file: string;
    frequency?: "daily" | "hourly" | "custom" | number;
    mkdir?: boolean;
    size?: number | string;
    dateFormat?: string;
    extension?: string;
    limit?: { count?: number };
  }

  export default function build(options: RollOptions): Promise<SonicBoom>;
}
