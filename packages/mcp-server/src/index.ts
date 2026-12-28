#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { MCP_SERVER_VERSION, createMagicResumeServer } from "./server";

const help = `Magic Resume MCP ${MCP_SERVER_VERSION}

Usage:
  magic-resume-mcp [--data-dir <path>]

Environment:
  MAGIC_RESUME_DATA_DIR   Override the shared resume data directory.

The server speaks MCP over stdio. It is normally started by an MCP client,
not run interactively. Diagnostics are written to stderr only.
`;

const parseArgs = (argv: string[]) => {
  let dataDir: string | undefined;
  let showHelp = false;
  let showVersion = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") showHelp = true;
    else if (arg === "--version" || arg === "-v") showVersion = true;
    else if (arg === "--data-dir") {
      dataDir = argv[index + 1];
      index += 1;
      if (!dataDir) throw new Error("--data-dir requires a path");
    } else if (arg.startsWith("--data-dir=")) {
      dataDir = arg.slice("--data-dir=".length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dataDir, showHelp, showVersion };
};

const main = async () => {
  const { dataDir, showHelp, showVersion } = parseArgs(process.argv.slice(2));
  if (showHelp) {
    process.stdout.write(help);
    return;
  }
  if (showVersion) {
    process.stdout.write(`${MCP_SERVER_VERSION}\n`);
    return;
  }

  const { server } = createMagicResumeServer({ dataDir });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    `Magic Resume MCP ${MCP_SERVER_VERSION} ready over stdio.\n`
  );
};

main().catch((error) => {
  process.stderr.write(
    `Magic Resume MCP failed: ${
      error instanceof Error ? error.stack || error.message : String(error)
    }\n`
  );
  process.exitCode = 1;
});
