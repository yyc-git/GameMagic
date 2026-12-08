import * as fs from "node:fs";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { RPC } from "gm-protocol";
import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import { run as deployRun } from "../../../platform-modules/flow-deploy/src/index";
import { redactArgs, resetTcbCacheForTests } from "../src/tcb";
import { createTcbStub, id36, key32, writeCredentials, type TcbStub } from "./tcb-stub";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(
  path.join(
    __dirname,
    "..",
    "..",
    "..",
    "笔记",
    "项目文档",
    "changes",
    "2026-12-08-v02-arch",
    "specs",
    "deploy-credentials.feature"
  )
);

let api: TestDaemon;
let stub: TcbStub;

afterEach(async () => {
  resetTcbCacheForTests();
  if (stub) {
    stub.cleanup();
  }
  if (api) {
    await api.close();
  }
});

function background(given: any): void {
  given(/^daemon 已在临时端口启动$/, async () => {
    api = await startTestDaemon();
  });
  given(/^已定位到可执行的 tcb 入口$/, () => {
    stub = createTcbStub();
    expect(fs.existsSync(stub.entry)).toBe(true);
  });
}

function ensureDemoProject(): Promise<unknown> {
  return newGameRun(makeContext(api, { id: "demo", name: "demo", requirement: "做一个方块跳跃游戏" }));
}

defineFeature(feature, (test) => {
  test("已登录时不重复登录", ({ given, when, then, and }) => {
    background(given);
    let result: any;

    given(/^tcb 当前已有有效登录态$/, () => {
      process.env.STUB_LOGGED_IN = "1";
    });
    when(/^调用 auth\.tcb\.ensure$/, async () => {
      result = await api.rpc(RPC.auth.tcb.ensure, {});
    });
    then(/^返回 method 应为 "([^"]+)"$/, (method: string) => {
      expect(result.method).toBe(method);
    });
    and(/^不应调用 tcb login$/, () => {
      expect(stub.logins()).toHaveLength(0);
    });
  });

  test("无登录态时读取凭据自动登录并部署成功", ({ given, when, then, and }) => {
    background(given);
    let ensured: any;

    given(/^tcb 当前无有效登录态$/, () => {
      process.env.STUB_LOGGED_IN = "0";
    });
    and(/^~\/\.teo-credentials\.json 含 secretId 36 字符与 secretKey 32 字符$/, () => {
      writeCredentials(stub, id36("id-"), key32("key-"));
    });
    when(/^调用 auth\.tcb\.ensure$/, async () => {
      ensured = await api.rpc(RPC.auth.tcb.ensure, {});
    });
    then(/^返回 ok 应为 true 且 method 为 "([^"]+)"$/, (method: string) => {
      expect(ensured.ok).toBe(true);
      expect(ensured.method).toBe(method);
    });
    when(/^调用 flow-deploy 部署项目 "([^"]+)"$/, async (id: string) => {
      await ensureDemoProject();
      ensured.deploy = await deployRun(makeContext(api, { id, name: id }));
    });
    then(/^部署结果 ok 应为 true$/, () => {
      expect(ensured.deploy.ok).toBe(true);
    });
    and(/^应返回可访问的部署 URL$/, () => {
      expect(ensured.deploy.url).toMatch(/^https:\/\//);
    });
  });

  test("凭据缺失时给出可操作提示", ({ given, when, then, and }) => {
    background(given);
    let result: any;

    given(/^tcb 无有效登录态$/, () => {
      process.env.STUB_LOGGED_IN = "0";
    });
    and(/^环境变量与 ~\/\.teo-credentials\.json 都不存在$/, () => {
      delete process.env.GM_TCB_API_KEY_ID;
      delete process.env.GM_TCB_API_KEY;
      if (fs.existsSync(stub.credentials)) {
        fs.rmSync(stub.credentials, { force: true });
      }
    });
    when(/^调用 auth\.tcb\.ensure$/, async () => {
      result = await api.rpc(RPC.auth.tcb.ensure, {});
    });
    then(/^返回 ok 应为 false 且 method 为 "([^"]+)"$/, (method: string) => {
      expect(result.ok).toBe(false);
      expect(result.method).toBe(method);
    });
    and(/^hint 应包含检查过的凭据路径$/, () => {
      expect(result.hint).toContain(stub.credentials);
    });
    and(/^hint 应包含可用的环境变量名$/, () => {
      expect(result.hint).toContain("GM_TCB_API_KEY_ID");
      expect(result.hint).toContain("GM_TCB_API_KEY");
    });
  });

  test("凭据长度不合法时给出提示", ({ given, when, then, and }) => {
    background(given);
    let result: any;
    const shortId = "SHORT12345";

    given(/^~\/\.teo-credentials\.json 的 secretId 只有 10 字符$/, () => {
      process.env.STUB_LOGGED_IN = "0";
      writeCredentials(stub, shortId, key32("key-"));
    });
    when(/^调用 auth\.tcb\.ensure$/, async () => {
      result = await api.rpc(RPC.auth.tcb.ensure, {});
    });
    then(/^返回 ok 应为 false$/, () => {
      expect(result.ok).toBe(false);
    });
    and(/^hint 应说明 secretId 长度不符合预期$/, () => {
      expect(result.hint).toContain("secretId 长度不符合预期");
    });
    and(/^hint 不应打印密钥的真实值$/, () => {
      expect(result.hint).not.toContain(shortId);
    });
  });

  test("环境变量优先于凭据文件", ({ given, when, then, and }) => {
    background(given);
    let result: any;
    const envId = id36("env-id-");
    const envKey = key32("env-key-");
    const fileKey = key32("file-key-");

    given(/^同时设置了 GM_TCB_API_KEY_ID\/GM_TCB_API_KEY 与 ~\/\.teo-credentials\.json$/, () => {
      process.env.STUB_LOGGED_IN = "0";
      process.env.GM_TCB_API_KEY_ID = envId;
      process.env.GM_TCB_API_KEY = envKey;
      writeCredentials(stub, id36("file-id-"), fileKey);
    });
    when(/^调用 auth\.tcb\.ensure$/, async () => {
      result = await api.rpc(RPC.auth.tcb.ensure, {});
    });
    then(/^应使用环境变量登录$/, () => {
      const logins = stub.logins();
      expect(logins).toHaveLength(1);
      expect(logins[0].join(" ")).toContain(envId);
    });
    and(/^不应读取 ~\/\.teo-credentials\.json 的 secretKey$/, () => {
      expect(result.ok).toBe(true);
      expect(stub.logins()[0].join(" ")).not.toContain(fileKey);
    });
  });

  test("密钥不落事件与日志", ({ given, when, then, and }) => {
    background(given);
    const id = id36("secret-id-");
    const key = key32("secret-key-");

    given(/^使用合法凭据完成一次自动登录$/, async () => {
      process.env.STUB_LOGGED_IN = "0";
      writeCredentials(stub, id, key);
      await ensureDemoProject();
      const result = await api.rpc(RPC.auth.tcb.ensure, {});
      expect(result.ok).toBe(true);
    });
    when(/^读取项目事件与被记录的日志$/, async () => {
      // events are scanned in the Then steps; logs are represented by redactArgs
    });
    then(/^事件 payload 中不应出现 secretKey 的真实值$/, async () => {
      const events = await api.rpc<any[]>(RPC.state.eventsList, { projectId: "demo" });
      expect(JSON.stringify(events)).not.toContain(key);
    });
    and(/^日志中 apiKey 参数应被替换为 "\*\*\*"$/, () => {
      const redacted = redactArgs(["login", "-k", "--apiKeyId", id, "--apiKey", key], [key]);
      expect(redacted.join(" ")).not.toContain(key);
      expect(redacted).toContain("***");
    });
  });

  test("登录失败时降级不崩溃", ({ given, when, then, and }) => {
    background(given);
    let ensured: any;
    let deployed: any;

    given(/^凭据存在但 tcb login 返回非零退出码$/, () => {
      process.env.STUB_LOGGED_IN = "0";
      process.env.STUB_LOGIN_OK = "0";
      writeCredentials(stub, id36("fail-id-"), key32("fail-key-"));
    });
    when(/^调用 auth\.tcb\.ensure 后调用 flow-deploy$/, async () => {
      ensured = await api.rpc(RPC.auth.tcb.ensure, {});
      await api.rpc(RPC.fs.mkdir, {
        ref: { root: "project", projectId: "demo", path: "." },
        recursive: true
      });
      deployed = await deployRun(makeContext(api, { id: "demo", name: "demo" }));
    });
    then(/^auth 结果应为 ok false$/, () => {
      expect(ensured.ok).toBe(false);
    });
    and(/^部署结果应为 ok false 且带 hint$/, () => {
      expect(deployed.ok).toBe(false);
      expect(deployed.hint).toBeTruthy();
    });
    and(/^daemon 进程应保持存活$/, async () => {
      const health = await api.rpc<any>(RPC.sys.health, {});
      expect(health.ok).toBe(true);
    });
  });

  test("并发部署复用登录缓存", ({ given, when, then, and }) => {
    background(given);
    let results: any[] = [];

    given(/^登录缓存仍在有效期内$/, async () => {
      process.env.STUB_LOGGED_IN = "0";
      writeCredentials(stub, id36("cache-id-"), key32("cache-key-"));
      const first = await api.rpc<any>(RPC.auth.tcb.ensure, {});
      expect(first.ok).toBe(true);
      expect(stub.logins()).toHaveLength(1);
    });
    when(/^并发发起两次 auth\.tcb\.ensure$/, async () => {
      results = await Promise.all([
        api.rpc<any>(RPC.auth.tcb.ensure, {}),
        api.rpc<any>(RPC.auth.tcb.ensure, {})
      ]);
    });
    then(/^最多只应执行一次 tcb login$/, () => {
      expect(stub.logins()).toHaveLength(1);
    });
    and(/^两次调用都应返回 ok true$/, () => {
      expect(results.every((item) => item.ok === true)).toBe(true);
    });
  });
});
