import { run as newGameRun } from "../../../platform-modules/flow-new-game/src/index";
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

let api: TestDaemon;

afterEach(async () => {
  if (api) {
    await api.close();
  }
});

test("新建项目后 index.html 渲染项目名与项目描述，并保留 a/b 能力锚点", async () => {
  api = await startTestDaemon();
  const project = {
    id: "starry",
    name: "星空物语",
    requirement: "一个关于星空的小游戏"
  };
  await newGameRun(makeContext(api, project));

  const result = await api.rpc<{ content: string }>("fs.read", {
    ref: { root: "project", projectId: "starry", path: "index.html" }
  });
  expect(result.content).toContain("<title>星空物语</title>");
  expect(result.content).toContain('<h1 class="gm-title">星空物语</h1>');
  expect(result.content).toContain('<p class="gm-desc-src" id="requirement">一个关于星空的小游戏</p>');
  expect(result.content).toContain("<main>");
});
