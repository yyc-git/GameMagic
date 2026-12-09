import { useEffect, useRef, useState } from "react";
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
      <div className="subtitle" data-testid="new-project-subtitle">
        产出直接可用的游戏，不是需要重写的原型
      </div>
      <div className="muted" data-testid="new-project-contrast" style={{ marginBottom: 8 }}>
        与「AI 生成草图」类工具不同，本平台的每次改动都在能力清单内，产物可直接运行与部署
      </div>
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
  /** Capability error code from the last match attempt (A5). */
  classification?: string;
  /** Number of `[data-gm-ai="added"]` nodes currently in the project (A4). */
  contextCount?: number;
  /** Increment to scroll/focus the prompt box from the preview panel (A4). */
  focusToken?: number;
  onPromptChange(value: string): void;
  onRun(): void;
  onConfirm?(): void;
  onApply(): void;
  onDiscard(): void;
  /** A5: guided "remove" jumps to a proposal, never straight to apply. */
  onGuidedRemove?(): void;
}

const DEFAULT_PROMPT_PLACEHOLDER = "例如：在页面加一句「你好世界」";
const GUIDED_ADD_PLACEHOLDER = "输入要加的文字，例如：欢迎来到我的世界";

export function AiPanel(props: AiPanelProps): JSX.Element {
  const { status, stages, proposal } = props;
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const [guidedPlaceholder, setGuidedPlaceholder] = useState("");

  useEffect(() => {
    if (!props.focusToken) {
      return;
    }
    sectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    inputRef.current?.focus();
  }, [props.focusToken]);

  const contextCount = props.contextCount;
  const contextText =
    typeof contextCount === "number"
      ? contextCount === 0
        ? "当前页面还没有增加的说明文字"
        : `当前页面已有 ${contextCount} 段说明文字（可继续增加，或删除已增加的）`
      : "";
  const placeholder =
    guidedPlaceholder ||
    (typeof contextCount === "number" && contextCount > 0
      ? "输入要加的文字，例如：欢迎来到我的世界（或删除已增加的）"
      : typeof contextCount === "number"
        ? "输入要加的文字，例如：欢迎来到我的世界"
        : DEFAULT_PROMPT_PLACEHOLDER);
  const unmatched = props.classification === "E_CAPABILITY_UNMATCHED";
  const canRemove = (contextCount ?? 0) > 0;

  function guideAdd(): void {
    setGuidedPlaceholder(GUIDED_ADD_PLACEHOLDER);
    inputRef.current?.focus();
  }

  return (
    <section className="panel" data-testid="ai-panel" ref={sectionRef}>
      <h2>功能流程</h2>
      {typeof contextCount === "number" && (
        <div className="muted" data-testid="edit-context" data-context-count={contextCount}>
          {contextText}
        </div>
      )}
      <div className="stack">
        <textarea
          ref={inputRef}
          rows={3}
          placeholder={placeholder}
          value={props.prompt}
          onChange={(event) => props.onPromptChange(event.target.value)}
        />
        <button disabled={props.busy || !props.prompt.trim()} onClick={() => props.onRun()}>
          匹配能力
        </button>
      </div>
      {status === "matching" && <div className="notice">正在匹配能力…</div>}
      {status === "running" && <div className="notice">正在按模板生成改动…</div>}
      {unmatched && (
        <div className="guide" data-testid="capability-guide">
          <div className="guide-title">这个需求还做不到。你可以这样做：</div>
          <div className="stack">
            <button type="button" data-guide="add" onClick={() => guideAdd()}>
              ➕ 增加一段说明文字
            </button>
            <button
              type="button"
              className="secondary"
              data-guide="remove"
              disabled={!canRemove}
              onClick={() => props.onGuidedRemove?.()}
            >
              ➖ 删除已增加的文字
            </button>
          </div>
          {!canRemove && <div className="muted">当前页面没有可删除的说明文字</div>}
          <div className="muted">当前只支持以上两项。</div>
        </div>
      )}
      {/* 能力不匹配时由 capability-guide 面板统一说明，不再重复一条错误横幅 */}
      {props.error && !unmatched && <ErrorBanner message={props.error} hint={props.hint} />}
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
      {/* A3 收口修正：diff 必须始终可见 —— 用户要能看见改了什么才能判断是否应用。
          「不阻塞」只意味着提交期间预览可操作，不意味着跳过 diff 确认。 */}
      {props.files && props.files.length > 0 && (
        <DiffPanel
          files={props.files}
          busy={props.busy}
          onApply={() => props.onApply()}
          onDiscard={() => props.onDiscard()}
        />
      )}
      <div className="muted" style={{ marginTop: 8 }}>
        流程进度（{stages.map((segment) => humanizeStage({ stage: segment.stage }).label).join(" → ") || "无"}）
      </div>
      <StageList stages={stages} />
      {status === "ready" && (
        <div className="notice" data-testid="version-ready-hint">
          新版本已就绪，请在「运行预览」里决定是否切换
        </div>
      )}
      {status === "applied" && <div className="notice">改动已应用，点「运行」查看效果</div>}
    </section>
  );
}

export interface RunPreviewProps {
  url: string;
  /** A3: a new version is being prepared in a work copy; preview stays live. */
  applying?: boolean;
  /** A3: a prepared version is waiting for the user's explicit decision. */
  pendingVersion?: boolean;
  /** A3: the user kept the current version; the copy stays switchable. */
  keptVersion?: boolean;
  onEditHere?(): void;
  onSwitchVersion?(): void;
  onKeepVersion?(): void;
  onDiscardVersion?(): void;
}

export function RunPreview(props: RunPreviewProps): JSX.Element {
  return (
    <section className="panel" data-testid="run-preview">
      <h2>运行预览</h2>
      <div className="row" style={{ marginBottom: 8 }}>
        <button type="button" className="secondary" data-testid="edit-here" onClick={() => props.onEditHere?.()}>
          在这里改
        </button>
      </div>
      {!props.url && <div className="muted">点击项目上的「运行」后在这里预览</div>}
      {props.applying && (
        <div className="notice" data-testid="preview-still-live">
          正在准备新版本，当前版本仍可试玩
        </div>
      )}
      {props.url && (
        <div className="stack">
          <a href={props.url} target="_blank" rel="noreferrer">
            打开新窗口
          </a>
          <iframe src={props.url} title="运行预览" data-testid="preview-iframe" />
        </div>
      )}
      {props.pendingVersion && (
        <div className="version-ready" data-testid="version-ready">
          <div className="version-ready-title">
            {props.keptVersion ? "已保留当前版本（新版本仍在副本中）" : "新版本已就绪"}
          </div>
          <div className="row">
            <button type="button" data-testid="switch-version" onClick={() => props.onSwitchVersion?.()}>
              切换到新版本
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="keep-version"
              onClick={() => props.onKeepVersion?.()}
            >
              保留当前版本
            </button>
            <button
              type="button"
              className="secondary"
              data-testid="discard-version"
              onClick={() => props.onDiscardVersion?.()}
            >
              丢弃
            </button>
          </div>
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
