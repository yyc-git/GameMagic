const { spawn } = require("node:child_process");

function waitFor(url, attempts) {
  return new Promise((resolve, reject) => {
    const tick = (left) => {
      fetch(url)
        .then((res) => (res.ok ? resolve(res) : Promise.reject(new Error("not ready"))))
        .catch(() => {
          if (left <= 0) {
            reject(new Error("服务未就绪"));
            return;
          }
          setTimeout(() => tick(left - 1), 100);
        });
    };
    tick(attempts);
  });
}

exports.run = async function run(ctx) {
  ctx.append("task.started", { flow: "run", steps: ["start-server", "wait-ready"] });
  let lastError = "";
  for (let port = 43200; port < 43210; port += 1) {
    const child = spawn(process.execPath, ["server.cjs"], {
      cwd: ctx.projectDir,
      env: { ...process.env, PORT: String(port) },
      stdio: "ignore",
      windowsHide: true
    });
    ctx.registerChild(child);
    ctx.append("step.done", { step: "start-server", port, pid: child.pid });
    const url = `http://127.0.0.1:${port}/`;
    try {
      await waitFor(url, 50);
      ctx.append("step.done", { step: "wait-ready", url });
      ctx.append("run.started", { url, pid: child.pid });
      ctx.append("task.done", {});
      return { url, pid: child.pid };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      try {
        child.kill();
      } catch {
        // best effort
      }
    }
  }
  ctx.append("error.run", { flow: "run", message: lastError });
  throw new Error(`没有可用端口: ${lastError}`);
};
