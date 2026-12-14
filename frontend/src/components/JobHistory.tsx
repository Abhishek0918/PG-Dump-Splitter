import { Trash2 } from "lucide-react";
import type { JobResponse } from "../types";
import { formatBytes, formatDate, formatDuration, prettyJobName } from "../utils";

interface JobHistoryProps {
  jobs: JobResponse[];
  compact: boolean;
  activeId: string;
  filters: {
    jobFilter: string;
    statusFilter: string;
    jobSort: string;
    setJobFilter: (value: string) => void;
    setStatusFilter: (value: string) => void;
    setJobSort: (value: string) => void;
  };
  onCompact: () => void;
  onOpen: (jobId: string) => void;
  onDelete?: (jobId: string, jobName: string) => void;
}

export function JobHistory({
  jobs,
  compact,
  activeId,
  filters,
  onCompact,
  onOpen,
  onDelete
}: JobHistoryProps) {
  return (
    <div className="jobs-panel">
      <div className="jobs-toolbar">
        <input
          value={filters.jobFilter}
          onChange={(event) => filters.setJobFilter(event.target.value)}
          placeholder="Search jobs..."
        />
        <select
          aria-label="Filter jobs" value={filters.statusFilter}
          onChange={(event) => filters.setStatusFilter(event.target.value)}
        >
          <option value="all">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="running">Running</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
          <option value="queued">Queued</option>
        </select>
        <select
          aria-label="Sort jobs" value={filters.jobSort}
          onChange={(event) => filters.setJobSort(event.target.value)}
        >
          <option value="created-desc">Newest First</option>
          <option value="created-asc">Oldest First</option>
          <option value="size-desc">Largest Size</option>
          <option value="duration-desc">Longest Duration</option>
        </select>
        <button className="tool-button" onClick={onCompact} type="button">
          {compact ? "Standard View" : "Compact View"}
        </button>
      </div>

      <div className={`jobs-list ${compact ? "compact" : ""}`}>
        {jobs.length ? (
          jobs.map((job) => {
            const name = prettyJobName(job);
            return (
              <div
                className={`job-row ${activeId === job.job_id ? "active" : ""}`}
                key={job.job_id}
              >
                <button
                  className="job-open"
                  onClick={() => void onOpen(job.job_id)}
                  type="button"
                >
                  <span className="job-name">{name}</span>
                  <span className="job-meta">
                    {formatBytes(job.file_size_bytes)} | {formatDate(job.created_at)}
                  </span>
                </button>
                <span className={`status-pill ${job.status}`}>{job.status}</span>
                <span className="job-meta">{formatDuration(job.duration_seconds)}</span>
                {onDelete && !["running","queued"].includes(job.status) && (
                  <button
                    className="job-delete-btn"
                    title={`Delete job: ${name}`}
                    aria-label={`Delete job ${name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(job.job_id, name);
                    }}
                    type="button"
                  >
                    <Trash2 size={16}/>
                  </button>
                )}
              </div>
            );
          })
        ) : (
          <div className="empty-state">No jobs found matching your filters.</div>
        )}
      </div>
    </div>
  );
}