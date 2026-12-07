const fs = require("node:fs");
const path = require("node:path");

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeMarkdown(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeForFile(file, value) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".html" || ext === ".htm") {
    return escapeHtml(value);
  }
  if (ext === ".md" || ext === ".markdown") {
    return escapeMarkdown(value);
  }
  return value;
}

function replaceInTree(dir, metaDir, from, rawValue) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === metaDir || ent.name === "node_modules") {
      continue;
    }
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      replaceInTree(full, metaDir, from, rawValue);
      continue;
    }
    if (!ent.isFile()) {
      continue;
    }
    const text = fs.readFileSync(full, "utf8");
    if (text.includes(from)) {
      const to = escapeForFile(full, rawValue);
      fs.writeFileSync(full, text.split(from).join(to), "utf8");
    }
  }
}

exports.run = async function run(ctx) {
  const dir = ctx.projectDir;
  const steps = ["create-dir", "copy-template", "snapshot", "replace-requirement", "init-meta"];
  ctx.append("task.started", { flow: "new", steps });

  fs.mkdirSync(dir, { recursive: true });
  ctx.append("step.done", { step: "create-dir" });

  fs.cpSync(ctx.templateDir, dir, { recursive: true });
  ctx.append("step.done", { step: "copy-template" });

  const checkpoint = ctx.snapshot("scaffold");
  ctx.append("step.done", { step: "snapshot", checkpoint: checkpoint.seq });

  replaceInTree(dir, ctx.metaDir, "{{REQUIREMENT}}", ctx.requirement);
  ctx.append("step.done", { step: "replace-requirement" });

  fs.mkdirSync(path.join(dir, ctx.metaDir, "events"), { recursive: true });
  fs.mkdirSync(path.join(dir, ctx.metaDir, "checkpoints"), { recursive: true });
  fs.mkdirSync(path.join(dir, ctx.metaDir, "notes"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, ctx.metaDir, "config.json"),
    JSON.stringify(
      {
        id: ctx.projectId,
        name: ctx.name,
        requirement: ctx.requirement,
        createdAt: new Date().toISOString(),
        envId: "meta3d-local-9gacdhjl439cff76"
      },
      null,
      2
    ),
    "utf8"
  );
  ctx.append("step.done", { step: "init-meta" });

  ctx.saveTask({
    steps,
    index: steps.length - 1,
    checkpoints: [{ seq: checkpoint.seq, step: 2, label: checkpoint.label }]
  });

  ctx.append("project.created", { name: ctx.name, requirement: ctx.requirement });
  ctx.append("task.done", {});
  return { id: ctx.projectId };
};
