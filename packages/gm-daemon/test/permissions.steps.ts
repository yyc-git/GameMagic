import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { makeRpcClient, type ModContext, type ModuleManifest } from "gm-protocol";
import { ModHost } from "../../gm-ui/src/mod-host";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "permissions.feature"));

function manifest(permissions: string[]): ModuleManifest {
  return {
    id: "perm-test",
    kind: "platform-flow",
    layer: "platform",
    version: "0.2.0",
    protocol: "gm-protocol",
    protocolRange: "^0.2.0",
    format: "esm",
    entry: "./dist/static/js/main.js",
    exports: ["activate", "attempt"],
    permissions
  };
}

function context(recorded: string[]): ModContext {
  return {
    modId: "perm-test",
    protocolVersion: "0.2.0",
    project: { id: "demo" },
    rpc: makeRpcClient(<R = unknown>(method: string): Promise<R> => {
      recorded.push(method);
      return Promise.resolve({ ok: true } as R);
    }) as ModContext["rpc"],
    events: { list: async () => [], subscribe: () => () => undefined },
    ui: { mount: () => undefined, toast: () => undefined },
    append: async () => ({}) as never,
    log: () => undefined
  };
}

defineFeature(feature, (test) => {
  test("activate 收到受权限检查的 rpc 客户端", ({ given, when, then, and }) => {
    let caught: (Error & { code?: string }) | null = null;
    const recorded: string[] = [];
    let host: ModHost;
    let invokeResult: unknown = "not-called";

    given(/^一个只声明 state\.\* 权限的模组$/, async () => {
      host = new ModHost("0.2.0");
      await host.load({
        fetchManifests: async () => [manifest(["state.*"])],
        importModule: async () => ({
          activate: async (ctx: ModContext) => {
            try {
              await ctx.rpc.call("fs.write", {});
            } catch (err) {
              caught = err as Error & { code?: string };
            }
          },
          attempt: async () => undefined
        })
      });
    });

    when(/^activate 调用 fs\.write$/, async () => {
      await host.activate("perm-test", context(recorded));
    });

    then(/^应抛出 (E_[A-Z_]+)$/, (code: string) => {
      expect(caught).toBeTruthy();
      expect(caught?.code).toBe(code);
    });

    and(/^底层传输不应收到 fs\.write$/, () => {
      expect(recorded).not.toContain("fs.write");
    });

    and(/^invoke attempt 应正常返回$/, async () => {
      invokeResult = await host.invoke("perm-test", "attempt", context(recorded));
      expect(invokeResult).toBeUndefined();
    });
  });

  test("invoke 会用模组权限包裹 ModContext 参数", ({ given, when, then, and }) => {
    const recorded: string[] = [];
    let host: ModHost;
    let rejection: any = null;

    given(/^一个只声明 state\.\* 权限的模组$/, async () => {
      host = new ModHost("0.2.0");
      await host.load({
        fetchManifests: async () => [manifest(["state.*"])],
        importModule: async () => ({
          activate: async () => undefined,
          attempt: async (ctx: ModContext) => {
            await ctx.rpc.call("fs.write", {});
          }
        })
      });
    });

    when(/^invoke 调用 attempt 并尝试 fs\.write$/, async () => {
      try {
        await host.invoke("perm-test", "attempt", context(recorded));
      } catch (err) {
        rejection = err;
      }
    });

    then(/^应抛出 (E_[A-Z_]+)$/, (code: string) => {
      expect(rejection).toMatchObject({ code });
    });

    and(/^底层传输不应收到 fs\.write$/, () => {
      expect(recorded).not.toContain("fs.write");
    });
  });
});
