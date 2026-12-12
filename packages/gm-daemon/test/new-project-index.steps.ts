import * as path from "node:path";
import { defineFeature, loadFeature } from "jest-cucumber";
import { platformProject } from "../../../packages/gm-flow-runtime/src/index";
const newGameRun = platformProject.run;
import { makeContext, startTestDaemon, type TestDaemon } from "./helpers";

const feature = loadFeature(
  path.join(__dirname, "..", "..", "..", "specs", "new-project-index.feature")
);

let api: TestDaemon | null = null;
let html = "";

afterEach(async () => {
  if (api) {
    await api.close();
    api = null;
  }
});

defineFeature(feature, (test) => {
  test("新建项目后 index.html 渲染项目名与项目描述并保留能力锚点", ({ given, when, then, and }) => {
    given(/^daemon 已在临时端口启动$/, async () => {
      api = await startTestDaemon();
    });

    when(
      /^新建项目 "([^"]+)" 名 "([^"]+)" 需求 "([^"]+)"$/,
      async (id: string, name: string, requirement: string) => {
        await newGameRun(makeContext(api!, { id, name, requirement }));
        const result = await api!.rpc<{ content: string }>("fs.read", {
          ref: { root: "project", projectId: id, path: "index.html" }
        });
        html = result.content;
      }
    );

    then(/^index\.html 应包含 title、gm-title 与 gm-desc-src$/, () => {
      expect(html).toContain("<title>星空物语</title>");
      expect(html).toContain('<h1 class="gm-title">星空物语</h1>');
      expect(html).toContain(
        '<p class="gm-desc-src" id="requirement">一个关于星空的小游戏</p>'
      );
    });

    and(/^index\.html 应包含 main 容器$/, () => {
      expect(html).toContain("<main>");
    });
  });
});
