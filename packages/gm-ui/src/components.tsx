import { useState } from "react";
import type {
  DiffFile,
  GmEvent,
  ProjectSummary,
  StageSegment,
  TaskState
} from "gm-protocol";
import {
  humanizeEvent,
  humanizeStage,
  technicalLine,
  type StageTone
} from "./stage-labels";

const TONE_ICONS: Record<StageTone, string> = {
  run: "●",
  ok: "✓",
  warn: "!",
  fail: "✕"
};

export function AppShell({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <div className="app" data-testid="app-shell">
      {children}
    </div>
  );
}

export function LoadingState({ label = "加载中…" }: { label?: string }): JSX.Element {
  return (
    <section className="panel" data-testid="loading-state">
      <h2>{label}</h2>
      <div className="muted">正在从本地 daemon 获取数据</div>
    </section>
  );
}

export interface NewProjectPanelProps {
  name: string;
  description: string;
  busy?: boolean;
  notice?: string;
  hermesUnavailable?: boolean;
  onNameChange(value: string): void;
  onDescriptionChange(value: string): void;
  onSubmit(): void;
}

export function NewProjectPanel(props: NewProjectPanelProps): JSX.Element {
  return (
    <section className="panel" data-testid="new-project-panel">
      <h2>新建项目</h2>
      <div className="stack">
        <input
          type="text"
          placeholder="项目名"
          value={props.name}
          onChange={(event) => props.onNameChange(event.target.value)}
        />
        <textarea
          rows={4}
          placeholder="项目描述"
          value={props.description}
          onChange={(event) => props.onDescriptionChange(event.target.value)}
        />
        <button
          disabled={props.busy || !props.name.trim() || !props.description.trim()}
          onClick={() => props.onSubmit()}
        >
          提交
        </button>
        {props.hermesUnavailable && (
          <div className="error">hermes 不可用：请安装 hermes CLI 并确认其在 PATH 中。</div>
        )}
        {props.notice && <div className="notice">{props.notice}</div>}
      </div>
    </section>
  );
}

export function ErrorBanner({ message, hint }: { message: string; hint?: string }): JSX.Element {
  return (
    <div className="error banner" role="alert" data-testid="error-banner">
      <strong>{message}</strong>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

/**
 * User-facing flow progress. The main list only shows product language from
 * humanizeEvent; raw event types / payloads live behind an explicit toggle so
 * agent reasoning and internal codes never reach the default view (§13.4).
 */
export function FlowProgress({ events }: { events: GmEvent[] }): JSX.Element {
  const [showTechnical, setShowTechnical] = useState(false);
  return (
    <div className="flow-progress" data-testid="flow-progress">
      {events.length === 0 && <div className="muted">尚未产生流程记录</div>}
      <ol className="flow-steps">
        {events.map((event) => {
          const view = humanizeEvent(event);
          return (
            <li
              key={`${event.seq}-${event.type}`}
              className={`flow-step flow-tone-${view.tone}`}
              data-tone={view.tone}
            >
              <span className="flow-icon" aria-hidden="true">
                {TONE_ICONS[view.tone]}
              </span>
              <span className="flow-label">{view.label}</span>
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="secondary"
        data-testid="toggle-technical"
        onClick={() => setShowTechnical((value) => !value)}
      >
        {showTechnical ? "隐藏技术细节" : "显示技术细节"}
      </button>
      {showTechnical && (
        <pre className="technical" data-testid="flow-technical">
          {events.map((event) => technicalLine(event)).join("\n")}
        </pre>
      )}
    </div>
  );
}

export interface ProjectListProps {
  projects: ProjectSummary[];
  selectedId?: string;
  loading?: boolean;
  busy?: boolean;
  onSelect(id: string): void;
  onRun(id: string): void;
  onDeploy(id: string): void;
}

export function ProjectListPanel(props: ProjectListProps): JSX.Element {
  const { projects, selectedId, loading, busy } = props;
  return (
    <section className="panel" data-testid="project-list">
      <h2>项目列表</h2>
      {loading && <div className="muted">加载中…</div>}
      {!loading && projects.length === 0 && <div className="muted">暂无项目，填写项目名和项目描述创建一个吧</div>}
      {projects.map((project) => (
        <div
          key={project.id}
          className={`project${project.id === selectedId ? " active" : ""}`}
          onClick={() => props.onSelect(project.id)}
        >
          <div>{project.name}</div>
          <div className="muted">{new Date(project.createdAt).toLocaleString()}</div>
          <div className="row" style={{ marginTop: 6 }}>
            <button
              className="secondary"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                props.onRun(project.id);
              }}
            >
              运行
            </button>
            <button
              className="secondary"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                props.onDeploy(project.id);
              }}
            >
              部署
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

export function OperationBar(props: {
  canUndo: boolean;
  canRedo: boolean;
  busy?: boolean;
  onUndo(): void;
  onRedo(): void;
}): JSX.Element {
  return (
    <div className="row" style={{ marginBottom: 10 }} data-testid="operation-bar">
      <button className="secondary" disabled={props.busy || !props.canUndo} onClick={() => props.onUndo()}>
        撤销
      </button>
      <button className="secondary" disabled={props.busy || !props.canRedo} onClick={() => props.onRedo()}>
        重做
      </button>
    </div>
  );
}

export interface ProjectDetailProps {
  project?: ProjectSummary;
  task?: TaskState | null;
  events: GmEvent[];
  busy?: boolean;
  onUndo(): void;
  onRedo(): void;
}

export function ProjectDetailPanel(props: ProjectDetailProps): JSX.Element {
  const { project, task, events } = props;
  const canUndo = Boolean(task && task.cursor > 0);
  const canRedo = Boolean(task && task.cursor < task.checkpoints.length - 1);
  return (
    <section className="panel" data-testid="project-detail">
      <h2>任务详情{project ? ` · ${project.name}` : ""}</h2>
      {project?.requirement && (
        <div className="stack" style={{ marginBottom: 12 }}>
          <div className="muted">项目描述</div>
          <div>{project.requirement}</div>
        </div>
      )}
      <OperationBar
        canUndo={canUndo}
        canRedo={canRedo}
        busy={props.busy}
        onUndo={props.onUndo}
        onRedo={props.onRedo}
      />
      <div className="muted">
        checkpoint cursor: {task?.cursor ?? "-"} / {task ? task.checkpoints.length - 1 : "-"}
      </div>
      <h2 style={{ marginTop: 16 }}>流程进度</h2>
      <FlowProgress events={events} />
    </section>
  );
}

export function StageSegmentView({ segment }: { segment: StageSegment }): JSX.Element {
  const [open, setOpen] = useState(false);
  const view = humanizeStage({ stage: segment.stage });
  return (
    <li
      className={`stage stage-${segment.stage} flow-tone-${view.tone}`}
      data-testid={`stage-${segment.stage}`}
    >
      <div className="stage-head">
        <span className="flow-icon" aria-hidden="true">
          {TONE_ICONS[view.tone]}
        </span>
        <span className="stage-label">{view.label}</span>
      </div>
      <details className="raw-details" open={open}>
        <summary
          onClick={(event) => {
            event.preventDefault();
            setOpen((value) => !value);
          }}
        >
          {open ? "隐藏技术细节" : "显示技术细节"}
        </summary>
        {open && (
          <pre className="technical" data-testid={`stage-technical-${segment.stage}`}>
            {`stage=${segment.stage} · confidence=${segment.confidence}`}
          </pre>
        )}
      </details>
    </li>
  );
}

export function StageList({ stages }: { stages: StageSegment[] }): JSX.Element {
  if (!stages.length) {
    return <div className="muted">尚未产生阶段</div>;
  }
  return (
    <ol className="stages" data-testid="stage-list">
      {stages.map((segment, index) => (
        <StageSegmentView key={`${segment.stage}-${index}`} segment={segment} />
      ))}
    </ol>
  );
}

export function DiffPanel({
  files,
  busy,
  onApply,
  onDiscard
}: {
  files: DiffFile[];
  busy?: boolean;
  onApply(): void;
  onDiscard(): void;
}): JSX.Element {
  return (
    <div className="diff-panel" data-testid="diff-panel">
      <h3>待应用的改动（{files.length}）</h3>
      <ul className="diff-list">
        {files.map((file) => (
          <li key={file.path} className={`diff ${file.status}`}>
            <span className="diff-path">{file.path}</span>
            <span className="diff-stat">
              +{file.additions} / -{file.deletions} ({file.status})
            </span>
            {file.unified && <pre className="unified">{file.unified}</pre>}
          </li>
        ))}
      </ul>
      <div className="row">
        <button disabled={busy || !files.length} onClick={() => onApply()}>
          应用
        </button>
        <button className="secondary" disabled={busy} onClick={() => onDiscard()}>
          丢弃
        </button>
      </div>
    </div>
  );
}

export interface CapabilityProposal {
  capabilityId: string;
  name: string;
  params: Record<string, string>;
  target: { file: string; selector: string; op: "append" | "remove" };
  preview: string;
}

export interface AiPanelProps {
  prompt: string;
  busy?: boolean;
  status: "idle" | "matching" | "proposed" | "running" | "ready" | "applied" | "error";
  stages: StageSegment[];
  files?: DiffFile[];
  proposal?: CapabilityProposal | null;
  error?: string;
  hint?: string;
  onPromptChange(value: string): void;
  onRun(): void;
  onConfirm?(): void;
  onApply(): void;
  onDiscard(): void;
}

export function AiPanel(props: AiPanelProps): JSX.Element {
  const { status, stages, files = [], proposal } = props;
  return (
    <section className="panel" data-testid="ai-panel">
      <h2>功能流程</h2>
      <div className="stack">
        <textarea
          rows={3}
          placeholder="例如：在页面加一句「你好世界」"
          value={props.prompt}
          onChange={(event) => props.onPromptChange(event.target.value)}
        />
        <button disabled={props.busy || !props.prompt.trim()} onClick={() => props.onRun()}>
          匹配能力
        </button>
      </div>
      {status === "matching" && <div className="notice">正在匹配能力…</div>}
      {status === "running" && <div className="notice">正在按模板生成改动…</div>}
      {props.error && <ErrorBanner message={props.error} hint={props.hint} />}
      {proposal && (status === "proposed" || status === "ready" || status === "applied") && (
        <div className="proposal" data-testid="capability-proposal">
          <h3>已匹配能力：{proposal.name}</h3>
          <div className="muted">能力 ID：{proposal.capabilityId}</div>
          <div className="muted">目标文件：{proposal.target.file}</div>
          {Object.entries(proposal.params).map(([key, value]) => (
            <div key={key} className="muted">
              参数 {key}：{value}
            </div>
          ))}
          <div className="muted">预览</div>
          <pre className="preview">{proposal.preview}</pre>
          {status === "proposed" && (
            <button disabled={props.busy} onClick={() => props.onConfirm?.()}>
              确认执行
            </button>
          )}
        </div>
      )}
      <div className="muted" style={{ marginTop: 8 }}>
        流程进度（{stages.map((segment) => humanizeStage({ stage: segment.stage }).label).join(" → ") || "无"}）
      </div>
      <StageList stages={stages} />
      {status === "ready" && files.length > 0 && (
        <DiffPanel files={files} busy={props.busy} onApply={() => props.onApply()} onDiscard={() => props.onDiscard()} />
      )}
      {status === "applied" && <div className="notice">改动已应用，点「运行」查看效果</div>}
    </section>
  );
}

export function RunPreview({ url }: { url: string }): JSX.Element {
  return (
    <section className="panel" data-testid="run-preview">
      <h2>运行预览</h2>
      {!url && <div className="muted">点击项目上的「运行」后在这里预览</div>}
      {url && (
        <div className="stack">
          <a href={url} target="_blank" rel="noreferrer">
            打开新窗口
          </a>
          <iframe src={url} title="运行预览" />
        </div>
      )}
    </section>
  );
}

export interface ModSummary {
  id: string;
  label: string;
  status: "loaded" | "incompatible" | "error";
  detail?: string;
}

export function ModList({ mods }: { mods: ModSummary[] }): JSX.Element {
  return (
    <section className="panel" data-testid="mod-list">
      <h2>已装模组</h2>
      {mods.length === 0 && <div className="muted">暂无模组</div>}
      {mods.map((mod) => (
        <div key={mod.id} className={`mod mod-${mod.status}`}>
          <span>{mod.label}</span>
          <span className="muted"> [{mod.status}]</span>
          {mod.detail && <div className="muted">{mod.detail}</div>}
        </div>
      ))}
    </section>
  );
}
