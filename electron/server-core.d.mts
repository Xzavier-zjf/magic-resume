import type { Server } from "node:http";

export function startServer(options?: {
  port?: number;
  host?: string;
  clientDir?: string;
  entry?: { fetch: (request: Request) => Promise<Response> };
  silent?: boolean;
}): Promise<{ server: Server; port: number; host: string; url: string }>;
