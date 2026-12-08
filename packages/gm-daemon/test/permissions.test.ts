import { makeRpcClient, type ModContext, type ModuleManifest } from "gm-protocol";
import { ModHost } from "../../gm-ui/src/mod-host";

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

describe("manifest permission enforcement", () => {
  test("activate receives a permission-checked rpc client", async () => {
    let caught: (Error & { code?: string }) | null = null;
    const host = new ModHost("0.2.0");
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
    const recorded: string[] = [];
    await host.activate("perm-test", context(recorded));
    expect(caught).toBeTruthy();
    expect(caught?.code).toBe("E_FORBIDDEN");
    // The denied call never reached the underlying transport.
    expect(recorded).not.toContain("fs.write");

    await expect(
      host.invoke("perm-test", "attempt", context(recorded))
    ).resolves.toBeUndefined();
  });

  test("invoke wraps a ModContext argument with the module's permissions", async () => {
    const host = new ModHost("0.2.0");
    await host.load({
      fetchManifests: async () => [manifest(["state.*"])],
      importModule: async () => ({
        activate: async () => undefined,
        attempt: async (ctx: ModContext) => {
          await ctx.rpc.call("fs.write", {});
        }
      })
    });
    const recorded: string[] = [];
    await expect(host.invoke("perm-test", "attempt", context(recorded))).rejects.toMatchObject({
      code: "E_FORBIDDEN"
    });
    expect(recorded).not.toContain("fs.write");
  });
});
