import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api, setAuthToken } from "../api";
import type { ServerUser } from "../api";
import { useAuth } from "../hooks/useAuth";
import type { AuditReport, JobResponse, TreeNode, VisualizationPayload, SchemaIntelligencePayload, RestorePlan } from "../types";
import { ToastProvider, useToast } from "./ToastContext";
export type { ToastType } from "./ToastContext";
export { useToast } from "./ToastContext";

export type { ServerUser } from "../api";
export type ThemeMode = "system" | "light" | "dark";

// --- helpers ------------------------------------------
function loadLocal<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback)) as T;
  } catch {
    return fallback;
  }
}

// --- Auth Context -------------------------------------
interface AuthContextValue {
  user: ServerUser | null;
  loading: boolean;
  signIn: (email: string, password: string, remember: boolean) => Promise<ServerUser>;
  signUp: (name: string, email: string, password: string, confirm: string) => Promise<ServerUser>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAppAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAppAuth must be used inside AppProviders");
  return ctx;
}

// --- Theme Context ------------------------------------
interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside AppProviders");
  return ctx;
}

// --- Workspace Context --------------------------------
interface WorkspaceContextValue {
  jobs: JobResponse[];
  activeJob: JobResponse | null;
  setActiveJob: (job: JobResponse | null) => void;
  workspaceError: string;
  refreshJobs: (openFirst?: boolean) => Promise<void>;
  openJob: (jobId: string) => Promise<void>;
  deleteJob: (jobId: string) => Promise<boolean>;
  // Artifact data loaded after a job completes
  navigatorTree: TreeNode | undefined;
  outputTree: TreeNode | undefined;
  visualization: VisualizationPayload | null;
  schemaIntelligence: SchemaIntelligencePayload | null;
  restorePlan: RestorePlan | null;
  auditReport: AuditReport | null;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside AppProviders");
  return ctx;
}

// --- Combined Provider --------------------------------
export function AppProviders({ children }: { children: ReactNode }) {
  // Auth
  const auth = useAuth();

  // Theme
  const [theme, setThemeState] = useState<ThemeMode>(() => loadLocal<ThemeMode>("pgsplit.theme", "system"));

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  useEffect(() => {
    const applyTheme = () => {
      const resolved = theme === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = resolved;
      localStorage.setItem("pgsplit.theme", JSON.stringify(theme));
    };
    applyTheme();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  // Workspace
  const [jobs, setJobs] = useState<JobResponse[]>([]);
  const [workspaceError, setWorkspaceError] = useState("");
  const [activeJob, assignJob] = useState<JobResponse | null>(null);
  const [navigatorTree, setNavigatorTree] = useState<TreeNode | undefined>();
  const [outputTree, setOutputTree] = useState<TreeNode | undefined>();
  const [visualization, setVisualization] = useState<VisualizationPayload | null>(null);
  const [schemaIntelligence, setSchemaIntelligence] = useState<SchemaIntelligencePayload | null>(null);
  const [restorePlan, setRestorePlan] = useState<RestorePlan | null>(null);
  const [auditReport, setAuditReport] = useState<AuditReport | null>(null);
  const activeArtifactJobRef = useRef<string | null>(null);

  const clearArtifacts = useCallback(() => {
    setNavigatorTree(undefined);
    setOutputTree(undefined);
    setVisualization(null);
    setSchemaIntelligence(null);
    setRestorePlan(null);
    setAuditReport(null);
  }, []);

  const setActiveJob = useCallback((job: JobResponse | null) => {
    if (activeArtifactJobRef.current !== job?.job_id) {
      activeArtifactJobRef.current = job?.job_id || null;
      clearArtifacts();
    }
    assignJob(job);
  }, [clearArtifacts]);

  const loadArtifacts = useCallback(async (jobId: string) => {
    const [treeResult, vizResult, intelligenceResult, restoreResult, auditResult] = await Promise.allSettled([
      api.tree(jobId),
      api.visualization(jobId).then(result => {
        if (activeArtifactJobRef.current === jobId) setVisualization(result);
        return result;
      }),
      api.schemaIntelligence(jobId),
      api.restorePlan(jobId),
      api.audit(jobId),
    ]);
    if (activeArtifactJobRef.current !== jobId) return;
    const missing = [treeResult, vizResult, intelligenceResult, restoreResult, auditResult]
      .map((result, i) => result.status === "rejected" ? ["files", "diagrams", "schema", "restore plan", "health report"][i] : "")
      .filter(Boolean);
    setWorkspaceError(missing.length ? "Could not load " + missing.join(", ") + "." : "");
    if (treeResult.status === "fulfilled") {
      setNavigatorTree(treeResult.value.manifest?.navigator);
      setOutputTree(treeResult.value.tree);
    }
    if (intelligenceResult.status === "fulfilled") setSchemaIntelligence(intelligenceResult.value);
    if (restoreResult.status === "fulfilled") setRestorePlan(restoreResult.value);
    if (auditResult.status === "fulfilled") setAuditReport(auditResult.value);
  }, []);

  const openJob = useCallback(async (jobId: string) => {
    activeArtifactJobRef.current = jobId;
    clearArtifacts();
    setWorkspaceError("");
    let job;
    try {
      job = await api.job(jobId);
    } catch {
      if (activeArtifactJobRef.current === jobId) {
        assignJob(null);
        setWorkspaceError("Could not open this job. It may have expired.");
      }
      return;
    }
    if (activeArtifactJobRef.current !== jobId) return;
    setActiveJob(job);
    if (job.status === "completed") await loadArtifacts(jobId);
  }, [clearArtifacts, loadArtifacts]);

  const deleteJob = useCallback(async (jobId: string) => {
    try {
      await api.deleteJob(jobId);
      setJobs((prev) => prev.filter((j) => j.job_id !== jobId));
      if (activeJob?.job_id === jobId) {
        setActiveJob(null);
        activeArtifactJobRef.current = null;
        clearArtifacts();
      }
      return true;
    } catch {
      return false;
    }
  }, [activeJob, clearArtifacts]);

  const refreshJobs = useCallback(async (openFirst = false) => {
    try {
      const payload = await api.jobs();
      setJobs(payload);
      setWorkspaceError(old => old.startsWith("Could not refresh") ? "" : old);
      if (openFirst && payload.length && !activeJob) {
        await openJob(payload[0].job_id);
      }
    } catch {
      setWorkspaceError("Could not refresh job history. Check your connection.");
    }
  }, [activeJob, openJob]);

  // Auto-fetch jobs when user becomes available
  useEffect(() => {
    if (!auth.user) {
      setJobs([]);
      setActiveJob(null);
      setWorkspaceError("");
      return;
    }
    void refreshJobs(true);
  }, [auth.user]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ToastProvider>
      <AuthContext.Provider value={auth}>
        <ThemeContext.Provider value={{ theme, setTheme }}>
          <WorkspaceContext.Provider
            value={{
              workspaceError,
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
              auditReport,
            }}
          >
            {children}
          </WorkspaceContext.Provider>
        </ThemeContext.Provider>
      </AuthContext.Provider>
    </ToastProvider>
  );
}
