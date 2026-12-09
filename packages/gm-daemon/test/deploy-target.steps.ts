import { loadFeature, defineFeature } from "jest-cucumber";
import path from "node:path";
import { assertSafeTarget, slugifyProjectId } from "../../../platform-modules/flow-deploy/src/index";

const feature = loadFeature(path.join(__dirname, "../../../specs/deploy-target.feature"));

defineFeature(feature, (test) => {
  test("中文项目名应能推导出合法部署路径", ({ given, when, then, and }) => {
    let id = "";
    let target = "";
    let error: Error | null = null;

    given(/^项目 id 为 "(.*)"$/, (v: string) => {
      id = v;
    });

    when(/^推导部署目标路径$/, () => {
      try {
        target = assertSafeTarget(id);
      } catch (e) {
        error = e as Error;
      }
    });

    then(/^不应抛异常$/, () => {
      expect(error).toBeNull();
    });

    and(/^路径应匹配 "\/games\/<ascii>\/" 形式$/, () => {
      expect(target).toMatch(/^\/games\/[A-Za-z0-9._-]+\/$/);
    });
  });

  test("纯中文项目名应转为稳定哈希 slug", ({ given, when, then, and }) => {
    let id = "";
    let target = "";
    let first = "";
    let second = "";

    given(/^项目 id 为 "(.*)"$/, (v: string) => {
      id = v;
    });

    when(/^推导部署目标路径$/, () => {
      target = assertSafeTarget(id);
    });

    then(/^目标路径应为 "p-<8位十六进制>" 形式$/, () => {
      expect(target).toMatch(/^\/games\/p-[0-9a-f]{8}\/$/);
    });

    and(/^同一 id 连续推导两次结果应一致$/, () => {
      first = slugifyProjectId(id);
      second = slugifyProjectId(id);
      expect(first).toBe(second);
      expect(`/games/${first}/`).toBe(target);
    });
  });

  test("ASCII 项目 id 应原样保留", ({ given, when, then }) => {
    let id = "";
    let target = "";

    given(/^项目 id 为 "(.*)"$/, (v: string) => {
      id = v;
    });

    when(/^推导部署目标路径$/, () => {
      target = assertSafeTarget(id);
    });

    then(/^目标路径应为 "\/games\/(.*)\/"$/, (expected: string) => {
      expect(target).toBe(`/games/${expected}/`);
    });
  });

  test("含特殊字符或路径穿越的 id 必须被拒绝", ({ given, when, then }) => {
    const ids: string[] = [];
    const errors: string[] = [];

    given(/^以下非法项目 id$/, (table: Array<{ id: string }>) => {
      for (const row of table) {
        ids.push(row.id);
      }
    });

    when(/^推导部署目标路径$/, () => {
      for (const id of ids) {
        try {
          assertSafeTarget(id);
          errors.push(`__NO_THROW__:${id}`);
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
    });

    then(/^每一次都应抛「(.*)」$/, (msg: string) => {
      expect(ids.length).toBeGreaterThan(0);
      for (const err of errors) {
        expect(err).toBe(msg);
      }
    });
  });

  test("空 id 必须被拒绝", ({ given, when, then }) => {
    let error: string | null = null;

    given(/^项目 id 为空字符串$/, () => {
      // 前置：空字符串
      expect("").toBe("");
    });

    when(/^推导部署目标路径$/, () => {
      try {
        assertSafeTarget("");
      } catch (e) {
        error = (e as Error).message;
      }
    });

    then(/^应抛「(.*)」$/, (msg: string) => {
      expect(error).toBe(msg);
    });
  });
});
