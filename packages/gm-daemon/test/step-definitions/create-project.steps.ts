import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { createProject, getEvents, listProjects, undoProject } from "../../src/core";

const feature = loadFeature(path.join(__dirname, "..", "features", "create-project.feature"));

interface StoredTask {
  checkpoints: Array<{ seq: number; step: number; label: string }>;
}

function taskOf(root: string, projectId: string): StoredTask {
  return JSON.parse(
    fs.readFileSync(path.join(root, projectId, ".gamemagic", "task.json"), "utf8")
  ) as StoredTask;
}

function checkpointHtml(root: string, projectId: string, seq: number, label: string): string {
  return fs.readFileSync(
    path.join(root, projectId, ".gamemagic", "checkpoints", `${seq}-${label}`, "index.html"),
    "utf8"
  );
}

defineFeature(feature, (test) => {
  test("建项目后撤销到基线不弃项目", ({ given, when, then, and }) => {
    let root = "";
    let projectId = "";
    let undoError: Error | null = null;

    given(/^一个空的游戏项目根目录$/, () => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-daemon-bdd-"));
      process.env.GM_PROJECTS_DIR = root;
      process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../../..");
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
      expect(html).not.toContain("{{PROJECT_NAME}}");
    });

    and(/^第一个检查点应包含占位符已替换的 index.html$/, () => {
      const checkpoint = taskOf(root, projectId).checkpoints[0];
      expect(checkpoint).toBeTruthy();
      const html = checkpointHtml(root, projectId, checkpoint.seq, checkpoint.label);
      expect(html).not.toContain("{{REQUIREMENT}}");
      expect(html).not.toContain("{{PROJECT_NAME}}");
    });

    and(/^事件流至少有一条记录$/, () => {
      expect(getEvents(projectId).length).toBeGreaterThan(0);
    });

    when(/^我撤销一步$/, () => {
      try {
        undoProject(projectId);
      } catch (err) {
        undoError = err as Error;
      }
    });

    then(/^撤销应报 "nothing to undo"$/, () => {
      expect(undoError?.message).toMatch(/nothing to undo/);
    });

    and(/^index.html 不应包含占位符$/, () => {
      const html = fs.readFileSync(path.join(root, projectId, "index.html"), "utf8");
      expect(html).not.toContain("{{REQUIREMENT}}");
      expect(html).not.toContain("{{PROJECT_NAME}}");
    });

    and(/^项目应仍在项目列表中$/, () => {
      expect(listProjects().some((item) => item.id === projectId)).toBe(true);
    });

    and(/^事件流不应包含 project\.revoked$/, () => {
      expect(getEvents(projectId).some((item) => item.type === "project.revoked")).toBe(false);
    });
  });
});
