import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { GmEvent, HealthResponse, ProjectSummary } from "gm-shared";

type Project = ProjectSummary;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error((body as { error?: string }).error || `请求失败: ${res.status}`);
  }
  return body as T;
}

function post<T>(url: string): Promise<T> {
  return api<T>(url, { method: "POST" });
}

function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState("");
  const [events, setEvents] = useState<GmEvent[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [requirement, setRequirement] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [runUrl, setRunUrl] = useState("");
  const [fallbackUrl, setFallbackUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const selectedRef = useRef("");
  selectedRef.current = selected;

  async function refreshProjects(): Promise<Project[]> {
    try {
      const list = await api<Project[]>("/api/projects");
      setProjects(list);
      return list;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return [];
    }
  }

  async function loadEvents(id: string): Promise<void> {
    try {
      setEvents(await api<GmEvent[]>(`/api/projects/${encodeURIComponent(id)}/events`));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function select(id: string): void {
    setSelected(id);
    setRunUrl("");
    setFallbackUrl("");
    setNotice("");
    setError("");
    void loadEvents(id);
  }

  useEffect(() => {
    void refreshProjects();
    api<HealthResponse>("/api/health")
      .then(setHealth)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.onmessage = (message) => {
      try {
        const data = JSON.parse(message.data) as { projectId: string; event: GmEvent };
        if (data.projectId === selectedRef.current) {
          setEvents((prev) => {
            if (prev.some((item) => item.seq === data.event.seq && item.type === data.event.type)) {
              return prev;
            }
            return [...prev, data.event];
          });
        }
        if (data.event.type === "project.created" || data.event.type === "task.done") {
          void refreshProjects();
        }
        if (data.event.type === "project.revoked" || data.event.type === "task.undo") {
          void refreshProjects();
          if (data.projectId === selectedRef.current) {
            setSelected("");
            setEvents([]);
            selectedRef.current = "";
            setRunUrl("");
            setFallbackUrl("");
          }
        }
      } catch {
        // ignore malformed frames
      }
    };
    return () => source.close();
  }, []);

  async function createProject(): Promise<void> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const name = `project-${Date.now()}`;
      const created = await api<{ id: string; name: string }>("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, requirement })
      });
      setRequirement("");
      await refreshProjects();
      select(created.id);
      setNotice(`已创建项目 ${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function run(id: string): Promise<void> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await post<{ url: string }>(`/api/projects/${encodeURIComponent(id)}/run`);
      setRunUrl(result.url);
      setFallbackUrl("");
      setNotice(`运行中: ${result.url}`);
      void loadEvents(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function ship(id: string): Promise<void> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await post<{ ok: boolean; url: string; error?: string; hint?: string }>(
        `/api/projects/${encodeURIComponent(id)}/deploy`
      );
      if (result.ok) {
        setNotice(`部署成功: ${result.url}`);
        setRunUrl(result.url.startsWith("http") ? result.url : "");
        setFallbackUrl("");
      } else {
        setError(`${result.error || "部署失败"}\n${result.hint || ""}`);
        setFallbackUrl(result.url || "");
      }
      void loadEvents(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function undo(id: string): Promise<void> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await post(`/api/projects/${encodeURIComponent(id)}/undo`);
      setNotice("已撤销上一步");
      const list = await refreshProjects();
      if (list.some((project) => project.id === id)) {
        await loadEvents(id);
      } else {
        setSelected("");
        setEvents([]);
        selectedRef.current = "";
      }
      if (runUrl) {
        setRunUrl("");
      }
      setFallbackUrl("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const current = projects.find((item) => item.id === selected);
  const started = [...events].reverse().find((event) => event.type === "task.started");
  const steps = started ? ((started.payload.steps as string[] | undefined) || []) : [];
  const stepStatus: Record<string, "done" | "undone"> = {};
  for (const event of events) {
    if (event.type === "step.done" && typeof event.payload.step === "string") {
      stepStatus[event.payload.step] = "done";
    }
    if (event.type === "task.undo") {
      const undone = event.payload.undoneSteps;
      if (Array.isArray(undone)) {
        for (const step of undone) {
          if (typeof step === "string") {
            stepStatus[step] = "undone";
          }
        }
      }
    }
  }
  const doneSteps = steps.filter((step) => stepStatus[step] === "done");
  const currentStep = doneSteps.length ? doneSteps[doneSteps.length - 1] : steps[0];

  return (
    <div className="app">
      <section className="panel">
        <h2>新建项目</h2>
        <div className="stack">
          <textarea
            rows={5}
            placeholder="描述你想做的游戏需求……"
            value={requirement}
            onChange={(event) => setRequirement(event.target.value)}
          />
          <button disabled={busy || !requirement.trim()} onClick={() => void createProject()}>
            提交
          </button>
          {health && !health.hermes.available && (
            <div className="error">
              hermes 不可用：请安装 hermes CLI 并确认其在 PATH 中。
            </div>
          )}
          {error && <div className="error">{error}</div>}
          {fallbackUrl && (
            <a href={fallbackUrl} target="_blank" rel="noreferrer">
              本地回退: {fallbackUrl}
            </a>
          )}
          {notice && <div className="notice">{notice}</div>}
        </div>

        <h2 style={{ marginTop: 16 }}>项目列表</h2>
        {projects.length === 0 && <div className="muted">暂无项目</div>}
        {projects.map((project) => (
          <div
            key={project.id}
            className={`project${project.id === selected ? " active" : ""}`}
            onClick={() => select(project.id)}
          >
            <div>{project.name}</div>
            <div className="muted">{new Date(project.createdAt).toLocaleString()}</div>
            <div className="row" style={{ marginTop: 6 }}>
              <button
                className="secondary"
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation();
                  void run(project.id);
                }}
              >
                运行
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={(event) => {
                  event.stopPropagation();
                  void ship(project.id);
                }}
              >
                部署
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="panel">
        <h2>任务详情{current ? ` · ${current.name}` : ""}</h2>
        {current?.requirement && (
          <div className="stack" style={{ marginBottom: 12 }}>
            <div className="muted">需求</div>
            <div>{current.requirement}</div>
          </div>
        )}
        <div className="row" style={{ marginBottom: 10 }}>
          <button
            className="secondary"
            disabled={busy || !selected}
            onClick={() => void undo(selected)}
          >
            撤销上一步
          </button>
        </div>
        {steps.length === 0 && <div className="muted">选择项目后显示步骤时间线</div>}
        <ul className="steps">
          {steps.map((step) => {
            const status = stepStatus[step];
            return (
              <li
                key={step}
                className={`${status === "done" ? "done" : ""} ${
                  status === "undone" ? "undone" : ""
                } ${step === currentStep ? "current" : ""}`}
              >
                {step}
                {status === "undone" ? "（已撤销）" : ""}
              </li>
            );
          })}
        </ul>
        <h2 style={{ marginTop: 16 }}>事件流</h2>
        <div className="events">
          {events.map((event) => (
            <div key={`${event.seq}-${event.type}`}>
              #{event.seq} [{event.type}] {new Date(event.ts).toLocaleTimeString()}
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>运行预览</h2>
        {!runUrl && !fallbackUrl && (
          <div className="muted">点击项目上的「运行」后在这里预览</div>
        )}
        {runUrl && (
          <div className="stack">
            <a href={runUrl} target="_blank" rel="noreferrer">
              打开新窗口
            </a>
            <iframe src={runUrl} title="运行预览" />
          </div>
        )}
        {fallbackUrl && (
          <div className="stack" style={{ marginTop: 8 }}>
            <div className="muted">部署失败，已回退到本地静态文件：</div>
            <a href={fallbackUrl} target="_blank" rel="noreferrer">
              {fallbackUrl}
            </a>
            {/^https?:/i.test(fallbackUrl) && <iframe src={fallbackUrl} title="本地回退预览" />}
          </div>
        )}
      </section>
    </div>
  );
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(<App />);
}
