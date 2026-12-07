const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

exports.run = async function run(ctx) {
  const envId = "meta3d-local-9gacdhjl439cff76";
  const target = `/games/${ctx.projectId}/`;
  const args = ["hosting", "deploy", ".", target, "-e", envId];
  const localUrl = pathToFileURL(path.join(ctx.projectDir, "index.html")).href;

  ctx.append("task.started", { flow: "deploy", steps: ["upload", "report"] });

  if (process.env.GM_DEPLOY_DRY_RUN === "1") {
    ctx.append("step.done", { step: "upload", dryRun: true, args });
    ctx.append("task.done", { dryRun: true });
    return { ok: true, url: `https://${envId}.tcloudbaseapp.com${target}`, dryRun: true, args };
  }

  const result = spawnSync("tcb", args, {
    cwd: ctx.projectDir,
    shell: true,
    encoding: "utf8",
    timeout: 120000,
    windowsHide: true
  });

  if (result.status === 0) {
    const url = `https://${envId}.tcloudbaseapp.com${target}`;
    ctx.append("step.done", { step: "upload", url });
    ctx.append("task.done", { url });
    return { ok: true, url };
  }

  const error = (result.stderr || result.stdout || result.error?.message || "tcb 部署失败").trim();
  ctx.append("error", { flow: "deploy", message: error });
  return {
    ok: false,
    url: localUrl,
    error,
    hint: "CloudBase 部署失败，已回退到本地静态 URL；请先确认已登录 tcb（tcb login）。"
  };
};
