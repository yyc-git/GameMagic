import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { createProject, getEvents, listProjects, undoProject } from "../src/core";

const feature = loadFeature(path.join(__dirname, "create-project.feature"));

defineFeature(feature, (test) => {
  test("建项目后事件流有记录，撤销后回退", ({ given, when, then, and }) => {
    let root = "";
    let projectId = "";
    let snapshotStep = -1;
    let undoResult: { index: number } | null = null;

    given(/^一个空的游戏项目根目录$/, () => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-daemon-bdd-"));
      process.env.GM_PROJECTS_DIR = root;
      process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../..");
      process.env.GM_ARCH = "v01";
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
      const taskFile = path.join(root, projectId, ".gamemagic", "task.json");
      const task = JSON.parse(fs.readFileSync(taskFile, "utf8")) as {
        checkpoints: { step: number }[];
      };
      snapshotStep = task.checkpoints[task.checkpoints.length - 1].step;
      undoResult = undoProject(projectId);
    });

    then(/^index.html 应回退为占位符$/, () => {
      const html = fs.readFileSync(path.join(root, projectId, "index.html"), "utf8");
      expect(html).toContain("{{REQUIREMENT}}");
    });

    and(/^项目应不在项目列表中$/, () => {
      expect(listProjects().some((item) => item.id === projectId)).toBe(false);
    });

    and(/^事件流应包含 task.undo 且 index 与快照步号一致$/, () => {
      const undoEvent = getEvents(projectId).find((item) => item.type === "task.undo");
      expect(undoEvent).toBeTruthy();
      expect(undoResult?.index).toBe(snapshotStep);
      expect(undoResult?.index).toBe(undoEvent?.payload.toStep);
    });
  });
});
