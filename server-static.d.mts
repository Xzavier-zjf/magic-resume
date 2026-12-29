import type { IncomingMessage, ServerResponse } from "node:http";

export function getContentType(filePath: string): string;
export function resolveStaticFile(
  clientDir: string,
  pathname: string
): string | null;
export function serveStaticFile(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  clientDir: string
): boolean;
