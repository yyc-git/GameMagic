import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { createProject, flowRoute, getEvents, listProjects } from "../src/core";

const feature = loadFeature(path.join(__dirname, "..", "..", "..", "specs", "create-errors.feature"));

let root = "";

function setupRoot(): void {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-create-errors-"));
  process.env.GM_PROJECTS_DIR = root;
  process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../..");
  process.env.GM_ARCH = "v01";
}

afterEach(() => {
  delete process.env.GM_ARCH;
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
    root = "";
  }
});

defineFeature(feature, (test) => {
  test("重复创建项目写入 error.create 事件", ({ given, when, then, and }) => {
    let duplicateError: Error | null = null;

    given(/^一个空的 v01 项目根目录$/, () => {
      setupRoot();
    });

    when(/^创建名为 "([^"]+)" 需求为 "([^"]+)" 的项目$/, async (name: string, requirement: string) => {
      await createProject({ name, requirement });
    });

    and(/^再次创建同名项目$/, async () => {
      try {
        await createProject({ name: "dup-proj", requirement: "second" });
      } catch (err) {
        duplicateError = err as Error;
      }
    });

    then(/^第二次创建应报已存在$/, () => {
      expect(duplicateError?.message).toMatch(/已存在/);
    });

    and(/^事件流应包含 error\.create$/, () => {
      const events = getEvents("dup-proj");
      expect(events.some((event) => event.type === "error.create")).toBe(true);
    });
  });

  test("缺少需求写入 error.create 且项目不入列表", ({ given, when, then, and }) => {
    let createError: Error | null = null;

    given(/^一个空的 v01 项目根目录$/, () => {
      setupRoot();
    });

    when(/^创建名为 "([^"]+)" 需求为空的项目$/, async (name: string) => {
      try {
        await createProject({ name, requirement: "  " });
      } catch (err) {
        createError = err as Error;
      }
    });

    then(/^创建应报需求错误$/, () => {
      expect(createError?.message).toMatch(/需求/);
    });

    and(/^项目不应出现在项目列表$/, () => {
      expect(listProjects().some((item) => item.id === "no-req")).toBe(false);
    });

    and(/^事件目录应包含 error\.create$/, () => {
      const eventsDir = path.join(root, ".gamemagic", "events");
      expect(fs.existsSync(eventsDir)).toBe(true);
      const text = fs
        .readdirSync(eventsDir)
        .map((name) => fs.readFileSync(path.join(eventsDir, name), "utf8"))
        .join("");
      expect(text).toContain("error.create");
    });
  });

  test("v0.2 架构从不加载 legacy 流程", ({ given, when, then, and }) => {
    let createError: Error | null = null;

    given(/^v0\.2 架构$/, () => {
      setupRoot();
      process.env.GM_ARCH = "v02";
    });

    when(/^创建名为 "([^"]+)" 需求为 "([^"]+)" 的项目$/, async (name: string, requirement: string) => {
      try {
        await createProject({ name, requirement });
      } catch (err) {
        createError = err as Error;
      }
    });

    then(/^创建应报不加载 legacy$/, () => {
      expect(createError?.message).toMatch(/不加载 legacy/);
    });

    and(/^flowRoute "([^"]+)" 应为 null$/, (route: string) => {
      expect(flowRoute(route)).toBeNull();
    });
  });
});
