import { spawnSync } from "node:child_process";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { resolveTcbEntry } from "../src/tcb";
import { createTcbStub, type TcbStub } from "./tcb-stub";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "deploy-cli.feature"));

let stub: TcbStub | null = null;
let entry = "";
let result: ReturnType<typeof spawnSync> | null = null;

afterEach(() => {
  if (stub) {
    stub.cleanup();
    stub = null;
  }
});

defineFeature(feature, (test) => {
  test("能解析可执行的 tcb JS 入口并运行 --version", ({ given, when, then, and }) => {
    given(/^一个 tcb CLI 桩$/, () => {
      stub = createTcbStub();
      expect(stub).toBeTruthy();
    });

    when(/^解析 tcb 入口并以 --version 运行$/, () => {
      entry = resolveTcbEntry() as string;
      result = spawnSync(process.execPath, [entry, "--version"], {
        encoding: "utf8",
        timeout: 15000,
        windowsHide: true,
        shell: false
      });
    });

    then(/^入口应为绝对路径$/, () => {
      expect(entry).toBeTruthy();
      expect(path.isAbsolute(entry)).toBe(true);
    });

    and(/^进程应成功退出并输出版本号$/, () => {
      const output = `${result?.stdout || ""}${result?.stderr || ""}`;
      expect(result?.error).toBeUndefined();
      expect(result?.status).toBe(0);
      expect(output).toMatch(/\d+\.\d+\.\d+/);
    });
  });
});
