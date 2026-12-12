import { useEffect, useRef, useState } from "react";
import type {
  DiffFile,
  GmEvent,
  HealthResponse,
  PlatformModulesView,
  ProjectSummary,
  StageSegment,
  TaskState
} from "gm-protocol";
import { RPC } from "gm-protocol";
import {
  AiPanel,
  AppShell,
  ErrorBanner,
  LoadingState,
  ModList,
  NewProjectPanel,
  ProjectDetailPanel,
  ProjectListPanel,
  RunPreview,
  type CapabilityProposal,
  type ModSummary
} from "./components";
import type { ModStatus } from "./mod-host";
import { humanizeError } from "./stage-labels";
import {
  getProtocolVersion,
  getTask,
  health as fetchHealth,
  invokeKind,
  listEvents,
  listProjects,
  loadSession,
  rpc,
  slugify,
  subscribeEvents
} from "./rpc";

declare global {
  interface Window {
    __GM_MOD_HOST__?: { loaded: string[]; activated: string[]; statuses: ModStatus[] };
  }
}

function summaryFromStatuses(statuses: ModStatus[]): ModSummary[] {
  return statuses.map((item) => ({
    id: item.id,
    label: item.label,
    status: item.status,
    detail: item.detail
  }));
}

const ERROR_CODE_RE =
  /\b(E_[A-Z_]+|hermes_missing|timeout|nonzero_exit|no_session|empty_messages|path_escape|no_changes)\b/;

const ADDED_NODE_RE = /data-gm-ai\s*=\s*["']added["']/g;

/** Count `[data-gm-ai="added"]` markers in the current project's index.html (A4). */
export function countAddedNodes(html: string): number {
  return (html.match(ADDED_NODE_RE) ?? []).length;
}

/** Never surface a raw internal error code in the main UI (solution §13.4). */
function readableError(message: string, classification?: string): string {
  const code = (classification ?? "").trim() || ERROR_CODE_RE.exec(message)?.[1] || "";
  if (!code) {
    return message;
  }
  return humanizeError(code, message);
}

export function App(): JSX.Element {
  const [ready, setReady] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [task, setTask] = useState<TaskState | null>(null);
  const [events, setEvents] = useState<GmEvent[]>([]);
  const [modStatuses, setModStatuses] = useState<ModStatus[]>([]);
  const [runUrl, setRunUrl] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);

  const [prompt, setPrompt] = useState("");
  const [aiStatus, setAiStatus] = useState<
    "idle" | "matching" | "proposed" | "running" | "ready" | "applied" | "error"
  >("idle");
  // 同步并发守卫：setBusy/setAiStatus 是异步的，快速双击会让 aiRun 进入两次，
  // 从而建出两份 work 副本（2026-12-09 实测一次点击产生两个 runId）。
  const aiRunGuard = useRef(false);
  const [stages, setStages] = useState<StageSegment[]>([]);
  const [diffFiles, setDiffFiles] = useState<DiffFile[]>([]);
  const [aiRunId, setAiRunId] = useState("");
  const [proposal, setProposal] = useState<CapabilityProposal | null>(null);
  const [aiClassification, setAiClassification] = useState("");
  const [addedCount, setAddedCount] = useState<number | undefined>(undefined);
  const [editFocusToken, setEditFocusToken] = useState(0);
  const [pendingVersion, setPendingVersion] = useState(false);
  const [keptVersion, setKeptVersion] = useState(false);

  const selectedRef = useRef("");
  selectedRef.current = selectedId;

  async function refreshProjects(): Promise<ProjectSummary[]> {
    setProjectsLoading(true);
    try {
      const list = await listProjects();
      setProjects(list);
      return list;
    } finally {
      setProjectsLoading(false);
    }
  }

  async function loadProject(id: string): Promise<void> {
    try {
      setTask(await getTask(id));
      setEvents(await listEvents(id));
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : String(err)));
    }
  }

  async function refreshAddedCount(id: string): Promise<void> {
    if (!id) {
      setAddedCount(undefined);
      return;
    }
    try {
      const file = await rpc<{ content: string }>(RPC.fs.read, {
        ref: { root: "project", projectId: id, path: "index.html" }
      });
      setAddedCount(countAddedNodes(file.content));
    } catch {
      setAddedCount(undefined);
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await loadSession();
        // Modules are pure JSON and executed by the runtime server-side, so the
        // UI only needs their kind/id/status for display — it never imports a
        // module bundle.
        const view = await rpc<PlatformModulesView>(RPC.sys.platformModules);
        if (cancelled) {
          return;
        }
        const statuses: ModStatus[] = [];
        for (const list of Object.values(view.kinds)) {
          for (const item of list) {
            statuses.push({
              id: item.id,
              manifest: {
                id: item.id,
                kind: "",
                layer: "platform",
                version: getProtocolVersion(),
                protocol: "gm-protocol",
                protocolRange: "*",
                format: "esm",
                entry: "",
                exports: [],
                permissions: []
              },
              status: item.status === "available" ? "loaded" : "error",
              label: item.label,
              reasons: []
            });
          }
        }
        setModStatuses(statuses);
        window.__GM_MOD_HOST__ = {
          loaded: statuses.filter((s) => s.status === "loaded").map((s) => s.id),
          activated: [],
          statuses
        };
        setHealth(await fetchHealth());
        await refreshProjects();
        setReady(true);
      } catch (err) {
        if (!cancelled) {
          setError(readableError(err instanceof Error ? err.message : String(err)));
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    // Wait until loadSession() has populated the token: the SSE endpoint now
    // authenticates via ?token= (audit #16).
    if (!ready) {
      return;
    }
    const unsubscribe = subscribeEvents((event) => {
      if (event && "type" in event) {
        if (selectedRef.current) {
          setEvents((prev) =>
            prev.some((item) => item.seq === event.seq && item.type === event.type)
              ? prev
              : [...prev, event]
          );
          void getTask(selectedRef.current).then(setTask).catch(() => undefined);
        }
        if (
          event.type === "project.created" ||
          event.type === "task.done" ||
          event.type === "task.undo" ||
          event.type === "task.redo" ||
          event.type === "project.revoked" ||
          event.type === "ai.patch.applied"
        ) {
          void refreshProjects();
        }
      }
    });
    return unsubscribe;
  }, [ready]);

  async function selectProject(id: string): Promise<void> {
    setSelectedId(id);
    setNotice("");
    setError("");
    setHint("");
    setAiStatus("idle");
    setStages([]);
    setDiffFiles([]);
    setProposal(null);
    setAiClassification("");
    setPendingVersion(false);
    setKeptVersion(false);
    setEditFocusToken(0);
    await loadProject(id);
    await refreshAddedCount(id);
  }

  async function createProject(): Promise<void> {
    setBusy(true);
    setError("");
    setHint("");
    setNotice("");
    try {
      const name = projectName.trim();
      const requirement = projectDescription.trim();
      const id = slugify(name) || `project-${Date.now()}`;
      await invokeKind("platform.project", id, {
        action: "run",
        params: { name, requirement }
      });
      setProjectName("");
      setProjectDescription("");
      await refreshProjects();
      await selectProject(id);
      setNotice(`已创建项目 ${name}`);
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  function projectById(id: string): ProjectSummary | undefined {
    return projects.find((project) => project.id === id);
  }

  async function runProject(id: string, bust = false): Promise<void> {
    setBusy(true);
    setError("");
    setHint("");
    try {
      const result = await invokeKind<{ url: string }>("platform.run", id, { action: "run" });
      if (result?.url) {
        setRunUrl(bust ? `${result.url}${result.url.includes("?") ? "&" : "?"}v=${Date.now()}` : result.url);
        setNotice(`运行中: ${result.url}`);
      }
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function undo(): Promise<void> {
    if (!selectedId) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await rpc(RPC.state.undo, { projectId: selectedId });
      setNotice("已撤销");
      await refreshProjects();
      await loadProject(selectedId);
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function redo(): Promise<void> {
    if (!selectedId) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await rpc(RPC.state.redo, { projectId: selectedId });
      setNotice("已重做");
      await refreshProjects();
      await loadProject(selectedId);
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function aiRun(promptOverride?: string): Promise<void> {
    if (!selectedId) {
      return;
    }
    if (aiRunGuard.current) {
      return;
    }
    aiRunGuard.current = true;
    const effectivePrompt = promptOverride ?? prompt;
    if (promptOverride !== undefined) {
      setPrompt(promptOverride);
    }
    setBusy(true);
    setError("");
    setHint("");
    setAiStatus("matching");
    setAiClassification("");
    setProposal(null);
    setStages([]);
    setDiffFiles([]);
    setAiRunId("");
    setPendingVersion(false);
    setKeptVersion(false);
    try {
      const result = await invokeKind<{
        ok: boolean;
        proposal?: CapabilityProposal;
        error?: string;
        hint?: string;
        classification?: string;
      }>("platform.edit", selectedId, { action: "run", params: { prompt: effectivePrompt } });
      if (result?.ok && result.proposal) {
        setProposal(result.proposal);
        setAiStatus("proposed");
        setNotice(`已匹配能力：${result.proposal.name}`);
      } else {
        setAiStatus("error");
        setAiClassification(result?.classification ?? "");
        setError(readableError(result?.error ?? "未能匹配到可执行的能力", result?.classification));
        setHint(result?.hint ?? "");
      }
      await loadProject(selectedId);
    } catch (err) {
      setAiStatus("error");
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      aiRunGuard.current = false;
      setBusy(false);
    }
  }

  async function aiConfirm(): Promise<void> {
    if (!selectedId || !proposal) {
      return;
    }
    setBusy(true);
    setError("");
    setHint("");
    setAiStatus("running");
    setPendingVersion(false);
    setKeptVersion(false);
    try {
      const result = await invokeKind<{
        ok: boolean;
        runId?: string;
        error?: string;
        hint?: string;
        classification?: string;
        diff?: { files: DiffFile[] };
      }>("platform.edit", selectedId, { action: "applyProposal", params: { proposal } });
      setAiRunId(result?.runId ?? "");
      setDiffFiles(result?.diff?.files ?? []);
      if (result?.ok) {
        setAiStatus("ready");
        setPendingVersion(true);
        setNotice("新版本已就绪，请在预览面板决定是否切换");
      } else {
        setAiStatus("error");
        setAiClassification(result?.classification ?? "");
        setError(readableError(result?.error ?? "生成改动失败", result?.classification));
        setHint(result?.hint ?? "");
      }
      await loadProject(selectedId);
    } catch (err) {
      setAiStatus("error");
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  /**
   * A3: applying the prepared work copy is the only path that loads new
   * content, and it happens only after the user explicitly clicks switch.
   * If it fails we keep the old preview untouched and surface the reason.
   */
  async function aiSwitchVersion(): Promise<void> {
    if (!selectedId || !aiRunId) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const applied = await invokeKind<{ ok: boolean; blockedAt?: number }>(
        "platform.edit",
        selectedId,
        { action: "apply", runId: aiRunId }
      );
      if (applied && applied.ok === false) {
        throw new Error(
          applied.blockedAt ? `切换失败：改动被第 ${applied.blockedAt} 道检查拦下` : "切换失败"
        );
      }
      setAiStatus("applied");
      setDiffFiles([]);
      setPendingVersion(false);
      setKeptVersion(false);
      setNotice("已切换到新版本");
      await loadProject(selectedId);
      await refreshProjects();
      await refreshAddedCount(selectedId);
      await runProject(selectedId, true);
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  /** A3: keep the old preview; the prepared copy stays available for later. */
  function aiKeepVersion(): void {
    setKeptVersion(true);
    setNotice("已保留当前版本，新版本仍留在副本中");
  }

  /** A4: jump from the preview into the edit flow with current-page context. */
  function editHere(): void {
    setEditFocusToken((value) => value + 1);
  }

  /** A5: guided remove only asks for a proposal; it never applies directly. */
  function guidedRemove(): void {
    void aiRun("删除已增加的文字");
  }

  async function aiDiscard(): Promise<void> {
    if (!selectedId || !aiRunId) {
      return;
    }
    setBusy(true);
    try {
      await invokeKind("platform.edit", selectedId, { action: "discard", runId: aiRunId });
      setAiStatus("idle");
      setDiffFiles([]);
      setStages([]);
      setProposal(null);
      setPendingVersion(false);
      setKeptVersion(false);
      setNotice("已丢弃副本");
    } catch (err) {
      setError(readableError(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <AppShell>
        <LoadingState />
      </AppShell>
    );
  }

  const selectedProject = projectById(selectedId);
  return (
    <AppShell>
      <section className="panel">
        <NewProjectPanel
          name={projectName}
          description={projectDescription}
          busy={busy}
          notice={notice}
          hermesUnavailable={Boolean(health && !health.hermes.available)}
          onNameChange={setProjectName}
          onDescriptionChange={setProjectDescription}
          onSubmit={() => void createProject()}
        />
        <ProjectListPanel
          projects={projects}
          selectedId={selectedId}
          loading={projectsLoading}
          busy={busy}
          onSelect={(id) => void selectProject(id)}
          onRun={(id) => void runProject(id)}
        />
        <ModList mods={summaryFromStatuses(modStatuses)} />
      </section>

      <section className="panel">
        {error && <ErrorBanner message={error} hint={hint || undefined} />}
        <ProjectDetailPanel
          project={selectedProject}
          task={task}
          events={events}
          busy={busy}
          onUndo={() => void undo()}
          onRedo={() => void redo()}
        />
        <AiPanel
          prompt={prompt}
          busy={busy || !selectedId}
          status={aiStatus}
          stages={stages}
          files={diffFiles}
          proposal={proposal}
          error={aiStatus === "error" ? error : undefined}
          hint={hint}
          classification={aiClassification}
          contextCount={selectedId ? addedCount : undefined}
          focusToken={editFocusToken}
          onPromptChange={setPrompt}
          onRun={() => void aiRun()}
          onConfirm={() => void aiConfirm()}
          onApply={() => void aiSwitchVersion()}
          onDiscard={() => void aiDiscard()}
          onGuidedRemove={() => guidedRemove()}
        />
      </section>

      <RunPreview
        url={runUrl}
        applying={aiStatus === "running"}
        pendingVersion={pendingVersion}
        keptVersion={keptVersion}
        onEditHere={() => editHere()}
        onSwitchVersion={() => void aiSwitchVersion()}
        onKeepVersion={() => aiKeepVersion()}
        onDiscardVersion={() => void aiDiscard()}
      />
    </AppShell>
  );
}
