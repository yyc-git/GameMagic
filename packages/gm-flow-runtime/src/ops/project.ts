import type { PathRef, TaskCheckpoint } from "gm-protocol";
import { RPC } from "gm-protocol";
import type { OpContext, OpHandler, OpResult } from "../executor";
import { opFail, stringArray, stringValue } from "./util";

function ref(projectId: string, path: string): PathRef {
  return { root: "project", projectId, path };
}

function projectName(input: OpContext): string {
  return (
    stringValue(input.invocation.name) ??
    input.ctx.project.name ??
    input.ctx.project.id
  );
}

function requirementOf(input: OpContext): string {
  return (
    stringValue(input.invocation.requirement) ??
    input.ctx.project.requirement ??
    ""
  );
}

const projectValidate: OpHandler = (input): OpResult => {
  const name = projectName(input).trim();
  const requirement = requirementOf(input);
  if (!name) {
    opFail("E_BAD_PARAMS", "项目名不能为空", { path: "name" });
  }
  if (!requirement || !requirement.trim()) {
    opFail("E_BAD_PARAMS", "需求描述不能为空", { path: "requirement" });
  }
  input.state.project = { name, requirement };
  return { detail: { name, requirement } };
};

const verifyScaffold: OpHandler = async (input): Promise<OpResult> => {
  const projectId = input.ctx.project.id;
  const files = stringArray(input.params.files);
  const missing: string[] = [];
  for (const file of files) {
    try {
      await input.ctx.rpc.call(RPC.fs.stat, { ref: ref(projectId, file) });
    } catch {
      missing.push(file);
    }
  }
  if (missing.length > 0) {
    opFail("E_SCAFFOLD_INCOMPLETE", `脚手架缺少文件: ${missing.join(", ")}`, {
      missing
    });
  }
  return { detail: { files, missing } };
};

const commit: OpHandler = async (input): Promise<OpResult> => {
  const projectId = input.ctx.project.id;
  const name = projectName(input);
  const requirement = requirementOf(input);

  for (const dir of ["events", "checkpoints", "notes"]) {
    await input.ctx.rpc.call(RPC.fs.mkdir, {
      ref: ref(projectId, `.gamemagic/${dir}`),
      recursive: true
    });
  }

  // Project creation records two checkpoints: the scaffolded baseline ("init")
  // and the committed state ("scaffold"). Keep both so undo has a real base.
  const init = await input.ctx.rpc.call<{ seq: number; label: string; step: number }>(
    RPC.state.snapshot,
    { projectId, label: "init", step: 0 }
  );

  const config = {
    id: projectId,
    name,
    requirement,
    createdAt: new Date().toISOString(),
    envId: "meta3d-local-9gacdhjl439cff76"
  };
  await input.ctx.rpc.call(RPC.fs.write, {
    ref: ref(projectId, ".gamemagic/config.json"),
    content: JSON.stringify(config, null, 2)
  });

  const lastStep = input.def.steps.length - 1;
  const scaffold = await input.ctx.rpc.call<{ seq: number; label: string; step: number }>(
    RPC.state.snapshot,
    { projectId, label: "scaffold", step: lastStep }
  );

  const checkpoints: TaskCheckpoint[] = [
    { seq: init.seq, step: 0, label: init.label },
    { seq: scaffold.seq, step: lastStep, label: scaffold.label }
  ];
  await input.ctx.rpc.call(RPC.state.taskPut, {
    projectId,
    task: {
      steps: input.def.steps.map((step) => step.id),
      index: lastStep,
      checkpoints,
      cursor: checkpoints.length - 1
    }
  });

  await input.ctx.append("project.created", { name, requirement });
  input.state.checkpoints = checkpoints;
  input.state.checkpointSeq = scaffold.seq;
  return { detail: { checkpointSeq: scaffold.seq, checkpoints } };
};

export const projectOps: Record<string, OpHandler> = {
  "project.validate": projectValidate,
  "project.verifyScaffold": verifyScaffold,
  "project.commit": commit
};
