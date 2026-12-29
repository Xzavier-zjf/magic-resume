import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  getContentType,
  serveStaticFile
} from "../server-static.mjs";

let root: string;
let clientDir: string;
let server: Server | undefined;
let baseUrl: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "magic-resume-static-"));
  clientDir = join(root, "client");
  await mkdir(join(clientDir, "assets"), { recursive: true });
  await mkdir(join(root, "client-sibling"), { recursive: true });
  await writeFile(
    join(clientDir, "assets", "pdf.worker.min-test.mjs"),
    "self.onmessage = () => {};\n",
    "utf8"
  );
  await writeFile(join(root, "client-sibling", "secret.txt"), "do not serve", "utf8");
  server = createServer((req, res) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (!serveStaticFile(req, res, url, clientDir)) {
      res.statusCode = 404;
      res.end("missing");
    }
  });
  await new Promise<void>((resolveListen) => {
    server!.listen(0, "127.0.0.1", () => resolveListen());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  await new Promise<void>((resolveClose) => server?.close(() => resolveClose()) ?? resolveClose());
  await rm(root, { recursive: true, force: true });
});

describe("production static server", () => {
  it("serves .mjs workers with a JavaScript MIME type", async () => {
    expect(getContentType("worker.mjs")).toBe("text/javascript; charset=utf-8");
    const response = await fetch(`${baseUrl}/assets/pdf.worker.min-test.mjs`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(await response.text()).toContain("onmessage");

    const head = await fetch(`${baseUrl}/assets/pdf.worker.min-test.mjs`, {
      method: "HEAD"
    });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
  });

  it("serves other production asset types with expected content types", () => {
    expect(getContentType("font.woff2")).toBe("font/woff2");
    expect(getContentType("module.wasm")).toBe("application/wasm");
    expect(getContentType("app.webmanifest")).toBe(
      "application/manifest+json; charset=utf-8"
    );
  });

  it("does not serve siblings sharing the client directory prefix or traversal paths", async () => {
    for (const path of [
      "/..%2fclient-sibling/secret.txt",
      "/%2e%2e%2fclient-sibling%2fsecret.txt",
      "/assets/..%2f..%2fclient-sibling%2fsecret.txt"
    ]) {
      const response = await fetch(`${baseUrl}${path}`);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("do not serve");
    }
  });

  it("only serves static files for GET and HEAD", async () => {
    const response = await fetch(`${baseUrl}/assets/pdf.worker.min-test.mjs`, {
      method: "POST",
      body: "ignored"
    });
    expect(response.status).toBe(404);
  });
});
