import { CloudUpload, FileCode2, ArrowRight } from "lucide-react";
import { sampleFile } from "../components/Sample";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, browserRuntime, getAuthToken } from "../api";
import { useAppAuth, useWorkspace, useToast } from "../contexts/AppContext";
import { TreeView } from "../components/TreeView";
import { SearchResults } from "../components/SearchResults";
import { SchemaIntelligencePanel } from "../components/SchemaIntelligencePanel";
import { JobHistory } from "../components/JobHistory";
import { ErdView } from "../components/ErdView";
import { DependencyView } from "../components/DependencyView";
import { SqlPreview } from "../components/SqlPreview";
import { RestorePlanner } from "../components/RestorePlanner";
import { HealthAuditPanel } from "../components/HealthAuditPanel";
import { DetailsCard } from "../components/DetailsCard";
import { Metric } from "../components/Metric";
import { downloadAuthorized, filterTree } from "../helpers";
import type { DumpObject, JobEvent, JobResponse } from "../types";
import {
  formatBytes,
  formatCount,
  formatDate,
  formatDuration,
  prettyJobName,
  safeFilename
} from "../utils";

type View = "overview" | "files" | "erd" | "dependency" | "health" | "sql" | "restore";
type InputMode = "path" | "upload";

const viewLabels: Record<View, string> = {
  overview: "Overview",
  files: "Output Files",
  erd: "ERD",
  dependency: "Dependency Graph",
  sql: "SQL Preview",
  restore: "Restore Planner",
  health: "Schema Health"
};

const tabs = Object.entries(viewLabels) as Array<[View, string]>;

export default function SplitterPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAppAuth();
  const {
    jobs,
    activeJob,
    setActiveJob,
    refreshJobs,
    openJob,
    deleteJob,
    navigatorTree,
    outputTree,
    visualization,
    schemaIntelligence,
    restorePlan,
    auditReport, workspaceError
  } = useWorkspace();

  const toast = useToast();
  const [isDragging, setIsDragging] = useState(false);
  const [selectedUploadFile, setSelectedUploadFile] = useState<File | null>(null);
  const [activeView, setActiveView] = useState<View>(() => new URLSearchParams(window.location.search).get("view") === "health" ? "health" : "overview");
  const [inputMode, setInputMode] = useState<InputMode>("upload");
  const [cap, setCap] = useState({path_jobs:false, max_upload_bytes:0, retention_hours:0});
  const paths = cap.path_jobs;
  const [upload, setUpload] = useState<number | null>(null);
  const pending = useRef<XMLHttpRequest | null>(null);
  const current = useRef("");
  const selection = useRef(0);
  const [offline, setOffline] = useState(false);
  const [showUpload, setShowUpload] = useState(location.search.includes("new=1") || location.search.includes("sample="));
  useEffect(() => {
    void api.capabilities().then(setCap).catch(() => setMessage("Upload limits unavailable. Refresh to reconnect."));
  }, []);
  const [dumpPath, setDumpPath] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [selectedObject, setSelectedObject] = useState<DumpObject | null>(null);
  const [selectedSql, setSelectedSql] = useState("");
  const [sqlSearch, setSqlSearch] = useState("");
  const [selectedRestoreSql, setSelectedRestoreSql] = useState("");
  const [restoreMode, setRestoreMode] = useState("full");
  const [restoreSchema, setRestoreSchema] = useState("");
  const [filterInput, setFilterInput] = useState("");
  const [objectFilter, setObjectFilter] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setObjectFilter(filterInput), 150);
    return () => window.clearTimeout(timer);
  }, [filterInput]);
  const [globalSearch, setGlobalSearch] = useState("");
  const [searchResults, setSearchResults] = useState<DumpObject[]>([]);
  const [jobFilter, setJobFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [jobSort, setJobSort] = useState("created-desc");
  const [compactJobs, setCompactJobs] = useState(() => localStorage.getItem("pgsplit.compactJobs") === "1");
  const [focusMode, setFocusMode] = useState(() => localStorage.getItem("pgsplit.focusMode") === "1");
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [samples, setSamples] = useState<Array<{ time: number; processed: number }>>([]);

  const completed = activeJob?.status === "completed";
  const downloadable = completed && !activeJob?.archive_pending;
  const activeJobId = activeJob?.job_id || "";
  current.current = activeJobId;
  useEffect(() => {
    selection.current++;
    setSelectedObject(null);
    setEvents([]);
    setSelectedSql("");
    setSqlSearch("");
    setGlobalSearch("");
    setFilterInput("");
    setObjectFilter("");
    setSearchResults([]);
    setSamples([]);
    setInspectorOpen(false);
    setRestoreMode("full");
    setRestoreSchema("");
    setOffline(false);
    setBusy(false);
  }, [activeJobId]);
  useEffect(() => {selection.current++;setSelectedRestoreSql("");}, [activeJobId, restoreMode, restoreSchema]);
  useEffect(() => () => pending.current?.abort(), []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const view = params.get("view") as View;
    setActiveView(tabs.some(([key]) => key === view) ? view : "overview");
    if (params.get("sample") === "bookshop") setSelectedUploadFile(sampleFile());
  }, [location.search]);

  useEffect(() => {
    localStorage.setItem("pgsplit.focusMode", focusMode ? "1" : "0");
  }, [focusMode]);

  useEffect(() => {
    if (activeJob?.status === "running" || activeJob?.status === "queued" || activeJob?.status === "failed") {
      setConsoleOpen(true);
    }
    if (activeJob?.status === "completed") {
      setConsoleOpen(false);
    }
  }, [activeJob?.status]);

  useEffect(() => {
    if (!activeJobId) {
      setEvents([]);
      return;
    }
    void loadEvents(activeJobId);
  }, [activeJobId]);

  useEffect(() => {
    if (!activeJobId) return;
    if (browserRuntime.submit) {
      const changed = (event: Event) => {
        if ((event as CustomEvent).detail === activeJobId) void refreshActiveJob(activeJobId);
      };
      window.addEventListener("split-status", changed);
      const processing = ["queued", "running"].includes(String(activeJob?.status));
      const timer = processing ? window.setInterval(() => void refreshActiveJob(activeJobId), 350) : undefined;
      if (processing) void refreshActiveJob(activeJobId);
      return () => { clearInterval(timer); window.removeEventListener("split-status", changed); };
    }
    if (!["queued", "running"].includes(String(activeJob?.status))) return;
    let stopped = false;
    let timer: number;
    const poll = async () => {
      await refreshActiveJob(activeJobId);
      if (!stopped) timer = window.setTimeout(poll, 1200);
    };
    timer = window.setTimeout(poll, 500);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [activeJobId, activeJob?.status]);

  useEffect(() => {
    if (!activeJobId || !globalSearch.trim() || !completed) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const payload = await api.search(activeJobId, globalSearch.trim());
        if (!cancelled) setSearchResults(payload.items || []);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : String(error));
      }
    }, 240);
    return () => {cancelled = true;window.clearTimeout(timer);};
  }, [activeJobId, completed, globalSearch]);

  const throughput = useMemo(() => {
    if (samples.length < 2) return 0;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const seconds = (last.time - first.time) / 1000;
    return seconds > 0 ? Math.max((last.processed - first.processed) / seconds, 0) : 0;
  }, [samples]);

  const eta = useMemo(() => {
    if (!activeJob || !throughput) return null;
    const remaining = Math.max((activeJob.file_size_bytes || 0) - (activeJob.processed_bytes || 0), 0);
    return remaining > 0 ? remaining / throughput : null;
  }, [activeJob, throughput]);

  const sortedJobs = useMemo(() => {
    let next = [...jobs];
    if (jobFilter.trim()) {
      const needle = jobFilter.toLowerCase();
      next = next.filter((job) =>
        [job.job_id, job.input_name, job.source_path, job.status].some((value) =>
          String(value || "").toLowerCase().includes(needle)
        )
      );
    }
    if (statusFilter !== "all") next = next.filter((job) => job.status === statusFilter);
    next.sort((a, b) => {
      if (jobSort === "created-asc") return String(a.created_at).localeCompare(String(b.created_at));
      if (jobSort === "size-desc") return (b.file_size_bytes || 0) - (a.file_size_bytes || 0);
      if (jobSort === "duration-desc") return (b.duration_seconds || 0) - (a.duration_seconds || 0);
      return String(b.created_at).localeCompare(String(a.created_at));
    });
    return next;
  }, [jobs, jobFilter, statusFilter, jobSort]);

  const selectedRestoreScript = useMemo(() => {
    const scripts = restorePlan?.scripts || [];
    return (
      scripts.find(
        (script) =>
          script.mode === restoreMode &&
          (script.schema || "") === (restoreMode === "schema" ? restoreSchema : "")
      ) ||
      (restoreMode === "schema" && !restoreSchema
        ? scripts.find((script) => script.script_name === "schema_only.sql")
        : undefined) ||
      scripts[0]
    );
  }, [restoreMode, restorePlan?.scripts, restoreSchema]);

  const filteredNavigatorTree = useMemo(
    () => filterTree(navigatorTree, objectFilter),
    [navigatorTree, objectFilter]
  );
  const filteredOutputTree = useMemo(
    () => activeView === "files" ? filterTree(outputTree, objectFilter) : undefined,
    [activeView, outputTree, objectFilter]
  );

  function updateJobWithSamples(job: JobResponse) {
    setActiveJob(job);
    setSamples((previous) => {
      const now = Date.now();
      return [...previous, { time: now, processed: Number(job.processed_bytes) || 0 }].filter(
        (sample) => now - sample.time <= 8000
      );
    });
  }

  async function refreshActiveJob(jobId: string) {
    try {
      const job = await api.job(jobId);
      if (current.current !== jobId) return;
      setOffline(false);
      updateJobWithSamples(job);
      void loadEvents(jobId);
      if (job.status === "completed") {
        setBusy(false);
        if (!browserRuntime.submit || !completed) await openJob(jobId);
        await refreshJobs(false);
      }
      if (job.status === "failed" || job.status === "cancelled") {
        void refreshJobs(false);
        setBusy(false);
        setMessage(job.message || "Processing failed.");
      }
    } catch (error) {
      if (current.current === jobId) setOffline(true);
    }
  }

  async function loadEvents(jobId: string) {
    try {
      const next = await api.events(jobId);
      if (current.current === jobId) setEvents(next);
    } catch {
      if (current.current === jobId) setEvents([]);
    }
  }

  async function submitPath(event: FormEvent) {
    event.preventDefault();
    if (!dumpPath.trim()) {
      toast.warning("Please enter a SQL dump path.");
      return setMessage("Enter a dump path.");
    }
    setBusy(true);
    setMessage("");
    try {
      const job = await api.submitPath(dumpPath.trim());
      updateJobWithSamples(job);
      setShowUpload(false);
      navigate("/splitter", {replace:true});
      if (job.status === "completed") void openJob(job.job_id);
      await refreshJobs(false);
    } catch (error) {
      setBusy(false);
      const errMsg = error instanceof Error ? error.message : String(error);
      setMessage(errMsg);
      toast.error(errMsg);
    }
  }

  const executeUpload = useCallback((file: File) => {
    if (pending.current) return;
    if (!file.name.toLowerCase().endsWith(".sql") || !file.size) {
      return setMessage("Choose a non-empty plain-text .sql dump.");
    }
    if (cap.max_upload_bytes && file.size > cap.max_upload_bytes) {
      return setMessage("This file exceeds the " + formatBytes(cap.max_upload_bytes) + " limit. Use the local CLI for larger dumps.");
    }
    if (browserRuntime.submit) {
      try {
        const job = browserRuntime.submit(file);
        setBusy(true);
        setMessage("");
        updateJobWithSamples(job);
        setSelectedUploadFile(null);
        setShowUpload(false);
        setActiveView("overview");
        navigate("/splitter", { replace: true });
        void refreshJobs(false);
      } catch (error) {
        setMessage(String(error));
      }
      return;
    }
    setUpload(0);
    setBusy(true);
    setMessage("");
    const formData = new FormData();
    formData.append("file", file);
    const request = new XMLHttpRequest();
    request.open("POST", "/api/jobs/upload");
    const token = getAuthToken();
    if (token) request.setRequestHeader("Authorization", `Bearer ${token}`);
    request.upload.onprogress = (progress) => {
      if (!progress.lengthComputable) return;
      setUpload(Math.round(100 * progress.loaded / progress.total));
    };
    pending.current = request;
    request.timeout = 300000;
    request.onloadend = () => { pending.current = null; setUpload(null); setBusy(false); };
    request.onabort = () => setMessage("Upload stopped. You can try again.");
    request.ontimeout = () => setMessage("Upload timed out. Check job history before trying again.");
    request.onload = () => {
      try {
        if (request.status === 413) throw new Error("File exceeds the upload limit. Choose a smaller dump.");
        if (request.status === 429) throw new Error("Too many requests. Wait a minute before retrying.");
        if (request.status === 503) throw new Error("The queue is full or disk space is low. Try again shortly.");
        if (request.status === 401) throw new Error("Session expired. Sign in again to retry.");
        const payload = JSON.parse(request.responseText || "{}") as JobResponse;
        if (request.status < 200 || request.status >= 300) {
          throw new Error(String((payload as unknown as { detail?: string }).detail || request.statusText));
        }
        updateJobWithSamples(payload);
        setSelectedUploadFile(null);
        setShowUpload(false);
        setActiveView("overview");
        if (payload.status === "completed") void openJob(payload.job_id);
        navigate("/splitter", { replace: true });
        void refreshJobs(false);
      } catch (error) {
        setBusy(false);
        const errMsg = error instanceof Error ? error.message : String(error);
        setMessage(errMsg);
        // The inline message remains available until the next attempt.
      }
    };
    request.onerror = () => {
      setBusy(false);
      setMessage("Upload failed. Check your connection, then try again.");
    };
    request.send(formData);
  }, [cap, refreshJobs, toast, updateJobWithSamples, openJob]);

  function submitUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedUploadFile) {
      toast.warning("Please select or drop a .sql file first.");
      return setMessage("Select a .sql file.");
    }
    executeUpload(selectedUploadFile);
  }

  const handleDeleteJob = useCallback(async (jobId: string, jobName: string) => {
    if (!window.confirm(`Are you sure you want to delete job "${jobName}"? This will delete all split artifacts.`)) {
      return;
    }
    const success = await deleteJob(jobId);
    if (success) {
      toast.success(`Job "${jobName}" deleted.`);
    } else {
      toast.error(`Could not delete job "${jobName}".`);
    }
  }, [deleteJob, toast]);

  const selectObject = useCallback(async (objectId?: string) => {
    if (!activeJobId || !objectId) return;
    try {
      const sequence = ++selection.current;
      const object = await api.object(activeJobId, objectId);
      const source = await api.source(activeJobId, objectId);
      if (sequence !== selection.current || current.current !== activeJobId) return;
      setSelectedObject(object);
      setSelectedSql(source.sql || "");
      setActiveView("sql");
      setInspectorOpen(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }, [activeJobId]);

  async function previewRestoreScript() {
    if (!activeJobId || !selectedRestoreScript) return;
    try {
      const seq = ++selection.current;
      const payload = await api.restoreScript(activeJobId, selectedRestoreScript.mode, selectedRestoreScript.schema);
      if (current.current === activeJobId && selection.current === seq) setSelectedRestoreSql(payload.sql || "");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }

  const progress = upload ?? Math.max(0, Math.min(Number(activeJob?.progress_percent) || 0, 100));
  const breadcrumb = [
    "Workspace",
    activeJob ? prettyJobName(activeJob) : null,
    viewLabels[activeView],
    selectedObject?.schema,
    selectedObject?.object_type,
    selectedObject?.name
  ].filter(Boolean);

  if (!user) return null;

  return (
    <div className={`ide-shell ${focusMode ? "focus-mode" : ""} ${consoleOpen ? "console-open" : "console-collapsed"}`}>
      <header className="splitter-header">
        <div className="splitter-job-bar">
          <div className="job-context">
            <span className={`status-pill ${activeJob?.status || "idle"}`}>{activeJob?.status || "Idle"}</span>
            <div>
              <strong>{activeJob ? prettyJobName(activeJob) : "No active job"}</strong>
              <small>{activeJob?.current_step || "Choose a dump source to begin."}</small>
            </div>
          </div>
          <div className="job-search" onKeyDown={event=>{if(event.key==="Enter") setActiveView("overview")}}>
            <input
              value={globalSearch}
              onChange={(event) => setGlobalSearch(event.target.value)}
              aria-label="Search all objects" placeholder="Search objects, paths, schemas..."
            />
            <button className="tool-button" onClick={() => setActiveView("overview")}>Search</button>
          </div>
          <div className="job-progress" role="progressbar" aria-label={upload !== null ? "Uploading" : "Processing"} aria-valuenow={Math.round(progress)}>
            <div className="progress-track"><div className="progress-bar" style={{ width: `${progress}%` }} /></div>
            <strong>{Math.round(progress)}%</strong>
          </div>
          <div className="job-actions">
            <button className="tool-button" onClick={() => {setShowUpload(true); setActiveView("overview");setGlobalSearch("");}}>New split</button>
            <button
              className={`tool-button ${focusMode ? "active" : ""}`}
              onClick={() => setFocusMode((value) => !value)}
            >
              {focusMode ? "Exit Focus" : "Focus"}
            </button>
            <button
              className={`tool-button ${inspectorOpen ? "active" : ""}`}
              onClick={() => setInspectorOpen((value) => !value)}
            >
              Inspector
            </button>
            <button className="tool-button" onClick={() => void refreshJobs(false)}>Refresh</button>
            <button
              className={`tool-link ${completed ? "" : "disabled"}`}
              disabled={!completed}
              onClick={() =>
                void downloadAuthorized(
                  `/api/jobs/${activeJobId}/manifest`,
                  `${safeFilename(prettyJobName(activeJob) || "manifest")}.manifest.json`
                )
              }
            >
              Manifest
            </button>
            <button
              className={`tool-link primary ${downloadable ? "" : "disabled"}`}
              disabled={!downloadable}
              onClick={() =>
                void downloadAuthorized(
                  `/api/jobs/${activeJobId}/download`,
                  `${safeFilename(prettyJobName(activeJob) || "dump")}_split_output.zip`
                )
              }
            >
              {activeJob?.archive_pending ? "Preparing ZIP…" : "Download"}
            </button>
          </div>
        </div>
      </header>

      <main className={`workspace ${inspectorOpen ? "" : "right-collapsed"}`}>
        {!focusMode && (
          <aside className="pane navigator-pane">
            <div className="pane-header"><h2>Navigator</h2></div>
            <section className="navigator-section">
              <div className="section-line">
                <h3>Objects</h3>
                <input
                  value={filterInput}
                  onChange={(event) => setFilterInput(event.target.value)}
                  placeholder="Search objects"
                />
              </div>
              <TreeView key={activeJobId + ":" + objectFilter}
                node={filteredNavigatorTree}
                selectedId={selectedObject?.object_id}
                onSelect={selectObject}
                empty="Run or open a completed job."
              />
            </section>
          </aside>
        )}

        <section className="main-pane">
          <nav className="workbench-tabs" aria-label="Analysis views">
            {tabs.map(([view, label]) => (
              <button
                key={view} aria-current={activeView===view ? "page" : undefined} disabled={!completed && view !== "overview"}
                className={`workbench-tab ${activeView === view ? "active" : ""}`}
                onClick={() => setActiveView(view)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="breadcrumb-bar">
            {breadcrumb.map((part, index) => (
              <span key={`${part}-${index}`}>
                <span className={index === breadcrumb.length - 1 ? "breadcrumb-part" : ""}>{part}</span>
                {index < breadcrumb.length - 1 && <span className="breadcrumb-separator">/</span>}
              </span>
            ))}
          </div>
          {offline && <div role="status" className="notice">Connection interrupted. Retrying automatically…</div>}
          {upload !== null && <div role="status" className="notice">Uploading {selectedUploadFile?.name} · {upload}% <button className="tool-button" onClick={()=>pending.current?.abort()}>Stop upload</button></div>}
          {activeJob && upload === null && ["running", "queued", "failed", "cancelled"].includes(activeJob.status) && (
            <button type="button" onClick={async () => {
              try {
                const action = ["failed", "cancelled"].includes(activeJob.status) ? "retry" : "cancel";
                const job = await api.control(activeJobId, action);
                updateJobWithSamples(job);
                setBusy(["queued", "running"].includes(job.status));
                setMessage(job.status === "cancelled" ? "Cancelled" : action === "cancel" ? "Cancellation requested" : "Retry started");
                await refreshJobs(false);
              } catch (error) {
                setMessage(String(error));
              }
            }}>{["failed", "cancelled"].includes(activeJob.status) ? "Retry job" : "Cancel job"}</button>
          )}
          {message && <section role="status" className="notice">{message}<button className="tool-button" onClick={()=>setMessage("")}>Dismiss</button></section>}

          {activeView === "overview" && (
            <section className="workbench-view active">
              {(!activeJob || showUpload || ["failed","cancelled"].includes(activeJob.status)) && <section className="quick-start-card">

                <div className="quick-start-copy">
                  <span className="eyebrow">New split</span>
                  <h2>Process a PostgreSQL dump</h2>
                  <p>Choose a UTF-8 plain SQL dump{cap.max_upload_bytes > 0 && ` up to ${formatBytes(cap.max_upload_bytes)}`}. {browserRuntime.submit && "SQL stays on this device. Keep up to three jobs until you refresh or close this tab."} {cap.retention_hours > 0 && `Files expire ${cap.retention_hours} hours after the job ends.`}</p>
                  <details><summary>How to create a dump</summary><code>pg_dump --format=plain --no-owner mydb &gt; mydb.sql</code><p>Custom archives and compressed files need conversion before processing.</p></details>
                  <button type="button" className="tool-button" disabled={busy} onClick={() => {setInputMode("upload");setSelectedUploadFile(sampleFile());setMessage("")}}>Load bookshop sample</button>
                  <p className="sample-description">{selectedUploadFile?.name === "bookshop.sql" && "Synthetic example · 3 tables, 2 relationships and a missing primary key."}</p>
                </div>
                <div className="quick-start-controls">
                  {paths && <div className="segmented">
                    <button
                      className={`segment ${inputMode === "path" ? "active" : ""}`}
                      onClick={() => setInputMode("path")}
                    >
                      Use path
                    </button>
                    <button
                      className={`segment ${inputMode === "upload" ? "active" : ""}`}
                      onClick={() => setInputMode("upload")}
                    >
                      Upload file
                    </button>
                  </div>}
                  {inputMode === "path" ? (
                    <form className="input-form active" onSubmit={submitPath}>
                      <label>SQL dump path</label>
                      <div className="inline-submit">
                        <input
                          value={dumpPath}
                          onChange={(event) => setDumpPath(event.target.value)}
                          placeholder="C:\\Users\\abhishek.singh\\Downloads\\dump.sql"
                          disabled={busy}
                        />
                        <button className="run-button" disabled={busy}>Start Split</button>
                      </div>
                    </form>
                  ) : (
                    <form className="input-form active" onSubmit={submitUpload}>
                      <label>SQL dump file</label>
                      <div
                        className={`drag-drop-zone ${isDragging ? "dragging" : ""} ${selectedUploadFile ? "has-file" : ""}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDragging(false);
                          const file = e.dataTransfer.files?.[0];
                          if (file && !busy) {
                            setMessage("");
                            if (!file.name.toLowerCase().endsWith(".sql")) {
                              toast.warning("Please drop a .sql PostgreSQL dump file.");
                              return;
                            }
                            setSelectedUploadFile(file);
                          }
                        }}
                      >
                        <input
                          aria-label="SQL dump file" id="file-drop-input"
                          name="dump-file"
                          type="file"
                          accept=".sql"
                          disabled={busy}
                          className="visually-hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {setSelectedUploadFile(file);setMessage("");}
                            e.target.value = "";
                          }}
                        />
                        {selectedUploadFile ? (
                          <div className="drop-file-card">
                            <span className="drop-file-icon"><FileCode2/></span>
                            <div className="drop-file-info">
                              <span className="drop-file-name">{selectedUploadFile.name}</span>
                              <span className="drop-file-size">{formatBytes(selectedUploadFile.size)}</span>
                            </div>
                            <button
                              type="button"
                              className="tool-button"
                              onClick={() => setSelectedUploadFile(null)}
                              disabled={busy}
                            >
                              Remove
                            </button>
                            <button className="run-button" disabled={busy} type="submit">
                              {busy ? "Uploading..." : "Process Dump"}
                            </button>
                          </div>
                        ) : (
                          <label htmlFor="file-drop-input" className="drop-label">
                            <span className="drop-icon"><CloudUpload size={32}/></span>
                            <span className="drop-text-primary">Drag &amp; drop your PostgreSQL dump file here</span>
                            <span className="drop-text-secondary">or click to browse (.sql files)</span>
                          </label>
                        )}
                      </div>
                    </form>
                  )}
                </div>
              </section>}
              {completed && !showUpload && <section className="next-steps">
                <div><span className="eyebrow">Split complete</span><h2>{prettyJobName(activeJob)}</h2>
                <p>{activeJob?.object_count} {activeJob?.object_count===1?"object":"objects"} · {formatBytes(activeJob?.file_size_bytes)} · {formatDuration(activeJob?.duration_seconds)}</p></div>
                <div className="action-line">
                  <button className="tool-button" onClick={()=>setActiveView("erd")}>Explore tables <ArrowRight size={14}/></button>
                  <button className="tool-button" onClick={()=>setActiveView("health")}>Review findings {auditReport?.summary.total_issues ?? ""}</button>
                  <button className="tool-button" onClick={()=>setActiveView("restore")}>Plan restore</button>
                </div>
              </section>}
              {activeJob?.status === "failed" && <div role="alert" className="notice">{activeJob.message} Check the file encoding and COPY terminators, then choose a corrected dump or retry.</div>}

              {globalSearch.trim() && (
                <SearchResults query={globalSearch} items={searchResults} onSelect={selectObject} />
              )}

              {activeJob && !completed && <div className="overview-grid">
                <Metric label="Objects" value={formatCount(activeJob?.object_count || activeJob?.objects_processed)} />
                <Metric label="Processed" value={`${formatBytes(activeJob?.processed_bytes)} / ${formatBytes(activeJob?.file_size_bytes)}`} />
                <Metric label="Read Speed" value={throughput ? `${formatBytes(throughput)}/s` : "-"} />
                <Metric label="ETA" value={eta ? formatDuration(eta) : "-"} />
                <Metric label="Memory" value={activeJob?.memory_bytes ? formatBytes(activeJob.memory_bytes) : "Unavailable"} />
                <Metric label="Events" value={formatCount(activeJob?.events_count)} />
              </div>}

              {completed && !showUpload && <SchemaIntelligencePanel intelligence={schemaIntelligence} />}

              <JobHistory
                jobs={sortedJobs}
                compact={compactJobs}
                onCompact={() => {
                  const next = !compactJobs;
                  setCompactJobs(next);
                  localStorage.setItem("pgsplit.compactJobs", next ? "1" : "0");
                }}
                onOpen={(jobId) => {setShowUpload(false);setMessage("");void openJob(jobId);}}
                onDelete={handleDeleteJob}
                activeId={activeJobId}
                filters={{ jobFilter, statusFilter, jobSort, setJobFilter, setStatusFilter, setJobSort }}
              />
            </section>
          )}

          {activeView === "files" && (
            <section className="workbench-view active">
              <TreeView key={activeJobId + ":" + objectFilter}
                node={filteredOutputTree}
                selectedId={selectedObject?.object_id}
                onSelect={selectObject}
                empty="Output files will appear here."
              />
            </section>
          )}

          {activeView === "erd" && (
            <section className="workbench-view active">
              <ErdView key={activeJobId} onSelect={selectObject} visualization={visualization} filter={objectFilter} />
            </section>
          )}

          {activeView === "dependency" && (
            <section className="workbench-view active">
              <DependencyView key={activeJobId} onSelect={selectObject} visualization={visualization} filter={objectFilter} />
            </section>
          )}

          {activeView === "health" && (
            <section className="workbench-view active">
              <HealthAuditPanel key={activeJobId} report={auditReport} onSelect={selectObject} loading={completed && !auditReport && !workspaceError} />
            </section>
          )}

          {activeView === "sql" && (
            <section className="workbench-view active">
              <SqlPreview
                selectedObject={selectedObject}
                sql={selectedSql}
                query={sqlSearch}
                setQuery={setSqlSearch}
              />
            </section>
          )}

          {activeView === "restore" && (
            <section className="workbench-view active">
              <details className="restore-guide"><summary>Before restoring</summary>
                <p>Review warnings, check required extensions and use an empty test database first. Extract the entire ZIP and keep the folder structure intact.</p>
                <code>psql -X -v ON_ERROR_STOP=1 -d test_db -f {selectedRestoreScript?.path}</code>
                <p>Verify row counts, constraints and sequence values before using the restored database. Only run trusted scripts.</p>
              </details>
              <RestorePlanner
                plan={restorePlan}
                jobId={downloadable ? activeJobId : ""}
                mode={restoreMode}
                schema={restoreSchema}
                selectedScript={selectedRestoreScript}
                sql={selectedRestoreSql}
                setMode={setRestoreMode}
                setSchema={setRestoreSchema}
                onPreview={previewRestoreScript}
              />
            </section>
          )}
        </section>

        <aside className="pane details-pane">
          <div className="pane-header">
            <h2>Details</h2>
            <button className="icon-control" onClick={() => setInspectorOpen(false)}>&gt;</button>
          </div>
          <DetailsCard
            title="Job Details"
            rows={[
              ["Job ID", activeJob?.job_id || "-"],
              ["Source", prettyJobName(activeJob)],
              ["File Size", formatBytes(activeJob?.file_size_bytes)],
              ["Status", activeJob?.status || "-"],
              ["Created", formatDate(activeJob?.created_at)],
              ["Started", formatDate(activeJob?.started_at)],
              ["Finished", formatDate(activeJob?.finished_at)],
              ["Duration", formatDuration(activeJob?.duration_seconds)],
              ["Objects", formatCount(activeJob?.object_count)],
              ["Warnings", formatCount(activeJob?.warning_count)]
            ]}
          />
          <DetailsCard
            title="Selected Object"
            rows={[
              ["Name", selectedObject?.name || "-"],
              ["Type", selectedObject?.object_type || "-"],
              ["Schema", selectedObject?.schema || "-"],
              ["Path", selectedObject?.path || "-"],
              ["Dependencies", selectedObject?.dependencies?.join(", ") || "-"]
            ]}
          />
        </aside>
      </main>

      <section className="console-pane">
        <button className="console-header" type="button" onClick={() => setConsoleOpen((value) => !value)}>
          <h2>{consoleOpen ? "Hide Console" : "Show Console"}</h2>
          <div className="console-metrics">
            <span>stage: {activeJob?.stage || "idle"}</span>
            <span>speed: {throughput ? `${formatBytes(throughput)}/s` : "-"}</span>
            <span>eta: {eta ? formatDuration(eta) : "-"}</span>
          </div>
        </button>
        {consoleOpen && (
          <div className="console-log">
            {events.length
              ? events.map((event) => (
                  <div className="console-row" key={event.id}>
                    <span>{formatDate(event.created_at)}</span>
                    <span className={`level-${event.level}`}>{event.level}</span>
                    <span>{event.stage}</span>
                    <span>{event.message}</span>
                  </div>
                ))
              : "No job events yet."}
          </div>
        )}
      </section>
    </div>
  );
}
