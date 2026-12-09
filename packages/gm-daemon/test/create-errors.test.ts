import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createProject, flowRoute, getEvents, listProjects } from "../src/core";

describe("create failure events", () => {
  let root = "";

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-create-errors-"));
    process.env.GM_PROJECTS_DIR = root;
    process.env.GM_REPO_ROOT = path.resolve(__dirname, "../../..");
    // createProject is the v0.1 legacy flow entry; v0.2 must not load it (N7).
    process.env.GM_ARCH = "v01";
  });

  afterEach(() => {
    delete process.env.GM_ARCH;
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("duplicate project writes an error.create event", async () => {
    await createProject({ name: "dup-proj", requirement: "first" });
    await expect(createProject({ name: "dup-proj", requirement: "second" })).rejects.toThrow(
      /已存在/
    );
    const events = getEvents("dup-proj");
    expect(events.some((event) => event.type === "error.create")).toBe(true);
  });

  test("missing requirement writes an error.create event and does not list the project", async () => {
    await expect(createProject({ name: "no-req", requirement: "  " })).rejects.toThrow(/需求/);
    expect(listProjects().some((item) => item.id === "no-req")).toBe(false);

    const eventsDir = path.join(root, ".gamemagic", "events");
    expect(fs.existsSync(eventsDir)).toBe(true);
    const text = fs
      .readdirSync(eventsDir)
      .map((name) => fs.readFileSync(path.join(eventsDir, name), "utf8"))
      .join("");
    expect(text).toContain("error.create");
  });

  test("N7: v0.2 architecture never links the legacy flows", async () => {
    process.env.GM_ARCH = "v02";
    await expect(createProject({ name: "v02-proj", requirement: "x" })).rejects.toThrow(
      /不加载 legacy/
    );
    expect(flowRoute("ship")).toBeNull();
  });
});
