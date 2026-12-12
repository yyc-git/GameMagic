import * as fs from "node:fs";
import * as path from "node:path";
import {
  buildProposal,
  matchCapability,
  type CapabilityRules
} from "../../../packages/gm-flow-runtime/src/ops/capability";

// The capability rules now live inside the platform-edit module definition.
const repoRoot = path.resolve(__dirname, "../../..");
const sourceModule = JSON.parse(
  fs.readFileSync(
    path.join(repoRoot, "platform-modules", "platform-edit", "src", "module.json"),
    "utf8"
  )
) as { steps: { id: string; params?: { rules?: CapabilityRules } }[] };
const rules = sourceModule.steps.find((step) => step.id === "capability-match")!
  .params!.rules as CapabilityRules;

describe("capability matcher", () => {
  test("命中 a：在页面加一句带引号的文字", () => {
    const result = matchCapability('在页面加一句"你好世界"', rules);
    expect(result).toEqual({
      ok: true,
      match: { capabilityId: "add-index-text", params: { text: "你好世界" } }
    });
  });

  test("命中 b：删除已增加的描述文字", () => {
    const result = matchCapability("删除页面中增加的描述文字", rules);
    expect(result).toEqual({
      ok: true,
      match: { capabilityId: "remove-index-text", params: {} }
    });
  });

  test("多关键词取最长：更长关键词优先于单字关键词", () => {
    const custom: CapabilityRules = {
      unmatchedHint: "none",
      capabilities: [
        {
          id: "short",
          keywords: ["删"],
          params: {},
          target: { file: "index.html", selector: "main", op: "remove" }
        },
        {
          id: "long",
          keywords: ["删除文字"],
          params: {},
          target: { file: "index.html", selector: "main", op: "remove" }
        }
      ]
    };
    const result = matchCapability("删除文字", custom);
    expect(result.ok && result.match.capabilityId).toBe("long");
  });

  test("引号抽取支持中文弯引号与直角引号", () => {
    const curly = matchCapability("在页面添加“春天来了”", rules);
    expect(curly.ok && curly.match.params.text).toBe("春天来了");
    const corner = matchCapability("在页面添加『春天来了』", rules);
    expect(corner.ok && corner.match.params.text).toBe("春天来了");
  });

  test("无引号时取关键词后的剩余文本", () => {
    const result = matchCapability("在页面加一句你好世界", rules);
    expect(result.ok && result.match.params.text).toBe("你好世界");
  });

  test("抽不到 text 时报参数缺失", () => {
    const result = matchCapability("在页面增加一段描述文字", rules);
    expect(result).toEqual({
      ok: false,
      code: "E_CAPABILITY_PARAM_MISSING",
      hint: "请说明要加什么文字"
    });
  });

  test("模糊请求必须 UNMATCHED 并给出正面清单提示", () => {
    const result = matchCapability("把背景改成深空星空", rules);
    expect(result).toEqual({
      ok: false,
      code: "E_CAPABILITY_UNMATCHED",
      hint: rules.unmatchedHint
    });
    expect(rules.unmatchedHint).toContain("增加一段描述文字");
  });

  test("英文/中文混排仍能抽取引号中的英文文本", () => {
    const result = matchCapability('请添加 "Hello World" 到页面', rules);
    expect(result.ok && result.match.params.text).toBe("Hello World");
  });

  test("超过 maxLength 的文本被拒绝", () => {
    const tooLong = "a".repeat(201);
    const result = matchCapability(`加一句"${tooLong}"`, rules);
    expect(result).toMatchObject({
      ok: false,
      code: "E_CAPABILITY_PARAM_INVALID",
      hint: expect.stringContaining("200")
    });
  });

  test("提案包含能力名、参数、目标与预览", () => {
    const matched = matchCapability('在页面加一句"你好世界"', rules);
    expect(matched.ok).toBe(true);
    if (!matched.ok) {
      return;
    }
    const proposal = buildProposal(matched.match, rules);
    expect(proposal).not.toBeNull();
    expect(proposal?.capabilityId).toBe("add-index-text");
    expect(proposal?.params.text).toBe("你好世界");
    expect(proposal?.target).toEqual({ file: "index.html", selector: "main", op: "append" });
    expect(proposal?.preview).toBe('<div class="gm-desc" data-gm-ai="added">你好世界</div>');
  });
});
