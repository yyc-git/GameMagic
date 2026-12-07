import { createApp } from "./server";
import { killChildren } from "./core";
import { serverPort } from "./config";

const port = serverPort();
const server = createApp();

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
