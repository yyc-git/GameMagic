/**
 * Jest 全局 teardown：清理测试期间起的预览服务端口。
 *
 * 根因（2026-12-09 实证）：flow-run-game 成功起服务后没有 stop 逻辑（只有失败分支 kill），
 * 服务常驻 43200-43209。后续任何断言「预览正文含新内容」的测试都会连到旧服务，
 * 读到旧内容而失败 —— 表现为互相矛盾、无法复现的"随机红"。
 *
 * 修法与 e2e 一致：跑完清掉这些端口（e2e 侧由 @gts/e2e-core --teardown-ports 负责）。
 */
import { execSync } from "node:child_process";
import path from "node:path";

const PORTS = Array.from({ length: 10 }, (_, i) => 43200 + i);

function killListening(port: number): number {
  try {
    if (process.platform === "win32") {
      const out = execSync(`netstat -ano | findstr :${port}`, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"]
      });
      const pids = new Set<string>();
      for (const line of out.split("\n")) {
        if (!line.includes("LISTENING")) continue;
        const pid = line.trim().split(/\s+/).pop();
        if (pid && /^\d+/.test(pid)) pids.add(pid);
      }
      let n = 0;
      for (const pid of pids) {
        try {
          execSync(`taskkill /PID ${pid} /F /T`, { stdio: "ignore" });
          n += 1;
        } catch {
          // 进程可能已退出
        }
      }
      return n;
    }
    const out = execSync(`lsof -ti :${port} || true`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    let n = 0;
    for (const pid of out.trim().split("\n").filter(Boolean)) {
      try {
        execSync(`kill -9 ${pid}`, { stdio: "ignore" });
        n += 1;
      } catch {
        // ignore
      }
    }
    return n;
  } catch {
    return 0;
  }
}

export default function globalTeardown(): void {
  let killed = 0;
  for (const port of PORTS) killed += killListening(port);
  if (killed > 0) {
    // eslint-disable-next-line no-console
    console.log(`\n[jest-teardown] 🧹 清理了 ${killed} 个预览服务残留（端口 43200-43209）`);
  }
  void path;
}
