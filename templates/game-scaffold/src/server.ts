import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";

// When compiled to dist/server.js, `__dirname` is dist; when run from source it
// is src. Both resolve to the project root one level up.
const root = path.join(__dirname, "..");
const port = Number(process.env.PORT || 43200);

function isWithin(base: string, file: string): boolean {
  const rel = path.relative(base, file);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + path.sep) && !path.isAbsolute(rel));
}

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

http
  .createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const relative = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    const file = path.resolve(root, relative);
    if (!isWithin(root, file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": "*"
      });
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(file)] || "application/octet-stream",
      // The platform UI probes readiness from the browser (different port).
      "Access-Control-Allow-Origin": "*"
    });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, "127.0.0.1", () => {
    console.log(`game scaffold running at http://127.0.0.1:${port}/`);
  });
