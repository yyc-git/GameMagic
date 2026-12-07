import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

interface Project {
  id: string;
  name: string;
  createdAt: string;
  requirement?: string;
}

interface Event {
  seq: number;
  ts: string;
  actor: string;
  type: string;
  payload: Record<string, unknown>;
}

interface Health {
  ok: boolean;
  hermes: { available: boolean; version: string };
}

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
  const [events, setEvents] = useState<Event[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [requirement, setRequirement] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [runUrl, setRunUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const selectedRef = useRef("");
  selectedRef.current = selected;

  async function refreshProjects(): Promise<void> {
    try {
      setProjects(await api<Project[]>("/api/projects"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function loadEvents(id: string): Promise<void> {
    try {
      setEvents(await api<Event[]>(`/api/projects/${encodeURIComponent(id)}/events`));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function select(id: string): void {
    setSelected(id);
    setRunUrl("");
    setNotice("");
    setError("");
    void loadEvents(id);
  }

  useEffect(() => {
    void refreshProjects();
    api<Health>("/api/health")
      .then(setHealth)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    const source = new EventSource("/api/stream");
    source.onmessage = (message) => {
      try {
        const data = JSON.parse(message.data) as { projectId: string; event: Event };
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
      } else {
        setError(`${result.error || "部署失败"}\n${result.hint || ""}`);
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
      await loadEvents(id);
      if (runUrl) {
        setRunUrl("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const current = projects.find((item) => item.id === selected);
  const started = [...events].reverse().find((event) => event.type === "task.started");
  const steps = started ? ((started.payload.steps as string[] | undefined) || []) : [];
  const doneSteps = events
    .filter((event) => event.type === "step.done")
    .map((event) => event.payload.step as string);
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
            const done = doneSteps.includes(step);
            return (
              <li key={step} className={`${done ? "done" : ""} ${step === currentStep ? "current" : ""}`}>
                {step}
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
        {!runUrl && <div className="muted">点击项目上的「运行」后在这里预览</div>}
        {runUrl && (
          <div className="stack">
            <a href={runUrl} target="_blank" rel="noreferrer">
              打开新窗口
            </a>
            <iframe src={runUrl} title="运行预览" />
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
