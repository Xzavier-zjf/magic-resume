import { startServer } from "./server-core.mjs";

const port = Number(process.env.PORT || 3000);
const host = process.env.HOSTNAME || "0.0.0.0";

const running = await startServer({ port, host });
console.log(`Server running at ${running.url}`);
