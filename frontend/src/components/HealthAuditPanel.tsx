import { useState } from "react";
import { downloadText } from "../helpers";
import type { AuditReport, AuditSeverity } from "../types";

const severityOrder: AuditSeverity[] = ["critical", "warning", "optimization"];

function labelForRule(rule: string): string {
  return rule.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function buildRemediationSql(report: AuditReport): string {
  const lines = [
    "-- PGSplit Enterprise - Schema Health Review Notes",
    `-- Job ID: ${report.job_id || "unknown"}`,
    `-- Health Score: ${report.summary.score}/100 (Grade ${report.summary.grade})`,
    "",
  ];
  for (const issue of report.issues) {
    lines.push(`-- [${issue.severity.toUpperCase()}] ${issue.title}`);
    lines.push(...issue.remediation.split("\n").map(line => "-- " + line));
    lines.push("");
  }
  return lines.join("\n");
}

export function HealthAuditPanel({ report, loading, onSelect }: { onSelect: (id:string)=>void; report: AuditReport | null; loading?: boolean }) {
  const [severityFilter, filter] = useState("all");
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [copyStatus, setCopy] = useState("");
  if (loading) return <section className="health-panel empty-state">Loading schema health checks...</section>;
  if (!report) return <section className="health-panel empty-state">Health report unavailable. Reload the job to retry.</section>;

  const grouped = severityOrder.map((severity) => ({ severity, issues: report.issues.filter((issue) => issue.severity === severity) }));
  const summary = report.summary;

  return <section className="health-panel">
    <header className="health-summary">
      <div className={`health-score grade-${summary.grade.toLowerCase()}`}><strong>{summary.score}</strong><span>Health score</span><small>Grade {summary.grade}</small></div>
      <div className="health-copy"><span className="eyebrow">Schema Health</span><h2>{summary.total_issues ? "Prioritize risks before restoring" : "No risks detected by enabled checks"}</h2><p>{summary.passed_checks} of {summary.total_checks} checks passed. Findings are generated from the split output and its dependencies.</p></div>
      <div className="health-counts">{grouped.map(({ severity, issues }) => <div className={`health-count ${severity}`} key={severity}><strong>{issues.length}</strong><span>{severity}</span></div>)}</div>
      {summary.total_issues > 0 && (
        <button
          type="button"
          className="tool-button"
          onClick={() => downloadText(`review_${report.job_id || "schema"}.txt`, buildRemediationSql(report), "text/plain")}
        >
          Download review notes
        </button>
      )}
    </header>
    {summary.total_issues > 0 && <div className="action-line">
      <select aria-label="Filter findings" value={severityFilter} onChange={e=>filter(e.target.value)}>
        <option value="all">All findings</option>{grouped.map(g=><option value={g.severity} disabled={!g.issues.length} key={g.severity}>{g.severity} ({g.issues.length})</option>)}
      </select><span>Review suggested changes against your data before applying them.</span><span role="status">{copyStatus}</span>
    </div>}
    {summary.total_issues > 0 && grouped.filter(g=>severityFilter==="all" || g.severity===severityFilter).map(({ severity, issues }) => issues.length > 0 && <section className="health-group" key={severity}>
      <h3>{severity} findings <span>{issues.length}</span></h3>
      <div className="health-issues">{issues.slice(0, limits[severity] ?? 20).map((issue) => <article className={`health-issue ${issue.severity}`} key={issue.id}>
        <div className="health-issue-heading"><span className={`severity-chip ${issue.severity}`}>{issue.severity}</span><strong>{issue.title}</strong></div>
        <p>{issue.description}</p>
        <div className="health-issue-meta"><span>{issue.schema ? `${issue.schema}.` : ""}{issue.object_name}</span><span>{issue.object_type}</span><span>{issue.category}</span></div>
        <div className="health-remediation"><span>Recommended action</span><code>{issue.remediation}</code></div>
        <div className="action-line">
          <button className="tool-button" onClick={()=>onSelect(issue.object_id)}>Inspect SQL</button>
          <button className="tool-button" onClick={async()=>{try {await navigator.clipboard.writeText(issue.remediation);setCopy("Copied recommendation");}catch{setCopy("Select the recommendation to copy it manually.");}}}>Copy recommendation</button>
        </div>
      </article>)}</div>
      {issues.length > (limits[severity] ?? 20) &&
        <button className="tool-button" onClick={() => setLimits(prev => ({ ...prev, [severity]: (prev[severity] ?? 20) + 20 }))}>
          Show more {severity} findings ({issues.length - (limits[severity] ?? 20)} remaining)
        </button>}
    </section>)}
    {report.passed_rules.length > 0 && <footer className="health-passed">Passed checks: {report.passed_rules.map(labelForRule).join(" · ")}</footer>}
  </section>;
}
