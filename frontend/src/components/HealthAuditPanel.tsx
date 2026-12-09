import { downloadText } from "../helpers";
import type { AuditReport, AuditSeverity } from "../types";

const severityOrder: AuditSeverity[] = ["critical", "warning", "optimization"];

function labelForRule(rule: string): string {
  return rule.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function buildRemediationSql(report: AuditReport): string {
  const lines = [
    "-- PGSplit Enterprise - Schema Health Remediation Script",
    `-- Job ID: ${report.job_id || "unknown"}`,
    `-- Health Score: ${report.summary.score}/100 (Grade ${report.summary.grade})`,
    "",
  ];
  for (const issue of report.issues) {
    lines.push(`-- [${issue.severity.toUpperCase()}] ${issue.title}`);
    lines.push(issue.remediation);
    lines.push("");
  }
  return lines.join("\n");
}

export function HealthAuditPanel({ report, loading }: { report: AuditReport | null; loading?: boolean }) {
  if (loading) return <section className="health-panel empty-state">Loading schema health checks...</section>;
  if (!report) return <section className="health-panel empty-state">Complete a split to run the schema health audit.</section>;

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
          onClick={() => downloadText(`remediation_${report.job_id || "schema"}.sql`, buildRemediationSql(report), "text/sql")}
        >
          Download remediation.sql
        </button>
      )}
    </header>
    {summary.total_issues > 0 && grouped.map(({ severity, issues }) => issues.length > 0 && <section className="health-group" key={severity}>
      <h3>{severity} findings <span>{issues.length}</span></h3>
      <div className="health-issues">{issues.map((issue) => <article className={`health-issue ${issue.severity}`} key={issue.id}>
        <div className="health-issue-heading"><span className={`severity-chip ${issue.severity}`}>{issue.severity}</span><strong>{issue.title}</strong></div>
        <p>{issue.description}</p>
        <div className="health-issue-meta"><span>{issue.schema ? `${issue.schema}.` : ""}{issue.object_name}</span><span>{issue.object_type}</span><span>{issue.category}</span></div>
        <div className="health-remediation"><span>Recommended action</span><code>{issue.remediation}</code></div>
      </article>)}</div>
    </section>)}
    {report.passed_rules.length > 0 && <footer className="health-passed">Passed checks: {report.passed_rules.map(labelForRule).join(" · ")}</footer>}
  </section>;
}
