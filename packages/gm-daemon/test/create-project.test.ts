import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { createProject, getEvents, undoProject } from "../src/core";

const feature = loadFeature(path.join(__dirname, "create-project.feature"));

defineFeature(feature, (test) => {
  test("建项目后事件流有记录，撤销后回退", ({ given, when, then, and }) => {
    let root = "";
    let projectId = "";

    given(/^一个空的游戏项目根目录$/, () => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-daemon-bdd-"));
      process.env.GM_PROJECTS_DIR = root;
      process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../..");
    });

    when(/^我创建名为 "([^"]+)" 需求为 "([^"]+)" 的项目$/, async (name: string, requirement: string) => {
      const created = await createProject({ name, requirement });
      projectId = created.id;
    });

    then(/^项目目录应包含占位符已替换的 index.html$/, () => {
      const html = fs.readFileSync(path.join(root, projectId, "index.html"), "utf8");
      expect(html).toContain("做一个方块跳跃游戏");
      expect(html).not.toContain("{{REQUIREMENT}}");
    });

    and(/^事件流至少有一条记录$/, () => {
      expect(getEvents(projectId).length).toBeGreaterThan(0);
    });

    when(/^我撤销一步$/, () => {
      undoProject(projectId);
    });

    then(/^index.html 应回退为占位符$/, () => {
      const html = fs.readFileSync(path.join(root, projectId, "index.html"), "utf8");
      expect(html).toContain("{{REQUIREMENT}}");
    });
  });
});
