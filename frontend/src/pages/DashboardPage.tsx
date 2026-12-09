import { useNavigate } from "react-router-dom";
import { useAppAuth, useWorkspace } from "../contexts/AppContext";
import { Metric } from "../components/Metric";
import { formatBytes, formatCount, formatDate, prettyJobName } from "../utils";

export default function DashboardPage() {
  const { user } = useAppAuth();
  const { jobs, activeJob, openJob } = useWorkspace();
  const navigate = useNavigate();

  if (!user) return null;

  const completedJobs = jobs.filter((job) => job.status === "completed").length;
  const runningJobs = jobs.filter((job) => job.status === "running" || job.status === "queued").length;
  const totalBytes = jobs.reduce((sum, job) => sum + (job.file_size_bytes || 0), 0);
  const latestJobs = jobs.slice(0, 5);

  const handleOpenJob = (jobId: string) => {
    void openJob(jobId);
    navigate("/splitter");
  };

  return (
    <div className="hub-layout">
      <section className="hub-hero">
        <div>
          <span className="eyebrow">Workspace</span>
          <h2>Welcome, {user.name || user.email}</h2>
          <p>Split PostgreSQL dumps, inspect dependencies and schema health, compare versions, or plan RDS migrations.</p>
        </div>
        <div className="hub-stats">
          <Metric label="Jobs" value={formatCount(jobs.length)} />
          <Metric label="Completed" value={formatCount(completedJobs)} />
          <Metric label="Running" value={formatCount(runningJobs)} />
          <Metric label="Total Size" value={formatBytes(totalBytes)} />
        </div>
      </section>

      <section className="hub-panel">
        <div className="panel-title">
          <div>
            <h3>Recent splitter jobs</h3>
            <p>{activeJob ? `Active: ${prettyJobName(activeJob)} (${activeJob.status})` : "No active splitter job selected."}</p>
          </div>
          <button className="tool-button" onClick={() => navigate("/splitter")}>Open Splitter</button>
        </div>
        <div className="recent-jobs">
          {latestJobs.length ? latestJobs.map((job) => (
            <button className="recent-job" key={job.job_id} onClick={() => handleOpenJob(job.job_id)}>
              <span>
                <strong>{prettyJobName(job)}</strong>
                <small>{formatBytes(job.file_size_bytes)} | {formatDate(job.created_at)}</small>
              </span>
              <span className={`status-pill ${job.status}`}>{job.status}</span>
            </button>
          )) : <div className="empty-state">No jobs yet. Open the schema splitter to process your first dump.</div>}
        </div>
      </section>
    </div>
  );
}
