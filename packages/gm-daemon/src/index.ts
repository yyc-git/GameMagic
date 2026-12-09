import { createApp } from "./server";
import { killChildren } from "./core";
import { serverPort } from "./config";
import { ensureMcpToken, ensureToken } from "./token";
import { GM_PROTOCOL_VERSION } from "gm-protocol";

if (process.argv.includes("--version")) {
  console.log(`gm-daemon 0.2.0 (protocol ${GM_PROTOCOL_VERSION})`);
  process.exit(0);
}

if (process.argv.includes("--print-token")) {
  // N3a: local developers obtain the UI token from the foreground process or
  // the 0600 token file, never from an unauthenticated HTTP endpoint.
  console.log(ensureToken());
  process.exit(0);
}

const port = serverPort();
const server = createApp();
ensureToken();
ensureMcpToken();

server.listen(port, "127.0.0.1", () => {
  console.log(`[gm-daemon] listening http://127.0.0.1:${port}`);
});

function shutdown(): void {
  killChildren();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => {
  try {
    killChildren();
  } catch {
    // best effort
  }
});
