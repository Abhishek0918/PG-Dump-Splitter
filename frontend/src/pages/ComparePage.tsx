import { useState, useCallback, useMemo } from "react";
import { useWorkspace, useToast } from "../contexts/AppContext";
import { api } from "../api";
import { downloadText } from "../helpers";
import type { SchemaDiffResponse, DiffTableChange } from "../types";
import { prettyJobName } from "../utils";

function qualifiedName(schema: string | null | undefined, name: string) {
  return schema ? `${schema}.${name}` : name;
}

function SummaryCard({ label, value, variant }: { label: string; value: number; variant?: "added" | "removed" | "modified" | "neutral" }) {
  return (
    <div className={`diff-summary-card ${variant ?? "neutral"}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function ColumnDiffRow({ col }: { col: { name: string; data_type_from?: string | null; data_type_to?: string | null; type_changed: boolean; nullability_changed: boolean } }) {
  return (
    <div className="diff-column-row diff-modified">
      <span className="diff-col-name">{col.name}</span>
      {col.type_changed && (
        <span className="diff-col-change">
          <span className="diff-removed">{col.data_type_from ?? "?"}</span>
          {" -> "}
          <span className="diff-added">{col.data_type_to ?? "?"}</span>
        </span>
      )}
      {col.nullability_changed && <span className="diff-badge">nullability changed</span>}
    </div>
  );
}

function ModifiedTableCard({ table, defaultExpanded }: { table: DiffTableChange; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded ?? true);
  const totalChanges =
    table.columns.added.length +
    table.columns.removed.length +
    table.columns.modified.length +
    (table.primary_key_change ? 1 : 0) +
    table.foreign_keys.added.length +
    table.foreign_keys.removed.length;

  return (
    <div className="diff-table-card">
      <button className="diff-table-header" onClick={() => setExpanded((v) => !v)} type="button">
        <span className="diff-table-label">
          <span className="diff-badge modified">modified</span>
          {qualifiedName(table.schema, table.name)}
        </span>
        <span className="diff-table-meta">{totalChanges} change{totalChanges !== 1 ? "s" : ""} {expanded ? "?" : "?"}</span>
      </button>
      {expanded && (
        <div className="diff-table-body">
          {table.columns.added.map((col) => (
            <div key={col} className="diff-column-row diff-added">
              <span className="diff-badge added">+ col</span>
              <span className="diff-col-name">{col}</span>
            </div>
          ))}
          {table.columns.removed.map((col) => (
            <div key={col} className="diff-column-row diff-removed">
              <span className="diff-badge removed">- col</span>
              <span className="diff-col-name">{col}</span>
            </div>
          ))}
          {table.columns.modified.map((col) => (
            <ColumnDiffRow key={col.name} col={col} />
          ))}
          {table.primary_key_change && (
            <div className="diff-column-row diff-modified">
              <span className="diff-badge modified">PK changed</span>
              <span className="diff-col-change">
                <span className="diff-removed">[{table.primary_key_change.from.join(", ")}]</span>
                {" -> "}
                <span className="diff-added">[{table.primary_key_change.to.join(", ")}]</span>
              </span>
            </div>
          )}
          {table.foreign_keys.added.map((fk, i) => (
            <div key={i} className="diff-column-row diff-added">
              <span className="diff-badge added">+ FK</span>
              <span className="diff-col-name">{String((fk as Record<string, unknown>).constraint_name ?? "unnamed")}</span>
            </div>
          ))}
          {table.foreign_keys.removed.map((fk, i) => (
            <div key={i} className="diff-column-row diff-removed">
              <span className="diff-badge removed">- FK</span>
              <span className="diff-col-name">{String((fk as Record<string, unknown>).constraint_name ?? "unnamed")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function buildHtmlReport(diff: SchemaDiffResponse, baseName: string, targetName: string): string {
  const s = diff.summary;
  const dateStr = new Date().toLocaleString();
  const modifiedRows = diff.tables.modified
    .map(
      (t) => `
    <div class="table-item">
      <h3><span class="badge modified">modified</span> ${qualifiedName(t.schema, t.name)}</h3>
      ${t.columns.added.map((c) => `<div class="row added">+ Column: ${c}</div>`).join("")}
      ${t.columns.removed.map((c) => `<div class="row removed">- Column: ${c}</div>`).join("")}
      ${t.columns.modified
        .map(
          (c) =>
            `<div class="row mod">~ Column: ${c.name} (${c.data_type_from || "?"} &rarr; ${c.data_type_to || "?"})</div>`
        )
        .join("")}
      ${
        t.primary_key_change
          ? `<div class="row mod">~ Primary Key: [${t.primary_key_change.from.join(", ")}] &rarr; [${t.primary_key_change.to.join(", ")}]</div>`
          : ""
      }
    </div>`
    )
    .join("");

  const addedRows = diff.tables.added
    .map((t) => `<div class="table-item"><span class="badge added">+ table</span> ${qualifiedName(t.schema, t.name)}</div>`)
    .join("");

  const removedRows = diff.tables.removed
    .map((t) => `<div class="table-item"><span class="badge removed">- table</span> ${qualifiedName(t.schema, t.name)}</div>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>PGSplit Schema Diff Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 2rem; }
    .container { max-width: 1000px; margin: 0 auto; }
    h1 { color: #38bdf8; margin: 0 0 0.5rem 0; font-size: 1.8rem; }
    .meta { color: #94a3b8; font-size: 0.95rem; margin-bottom: 2rem; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 1rem; margin-bottom: 2rem; }
    .card { background: #1e293b; border-radius: 8px; padding: 1rem; border: 1px solid #334155; }
    .card strong { display: block; font-size: 1.6rem; }
    .card span { font-size: 0.75rem; color: #94a3b8; text-transform: uppercase; font-weight: 600; }
    .card.added { border-color: #22c55e; color: #4ade80; }
    .card.removed { border-color: #ef4444; color: #f87171; }
    .card.modified { border-color: #f59e0b; color: #fbbf24; }
    .section { background: #1e293b; border: 1px solid #334155; border-radius: 8px; margin-bottom: 1.5rem; padding: 1.5rem; }
    .section h2 { margin: 0 0 1rem 0; font-size: 1.25rem; border-bottom: 1px solid #334155; padding-bottom: 0.5rem; color: #e2e8f0; }
    .badge { display: inline-block; padding: 0.15rem 0.5rem; font-size: 0.75rem; font-weight: 700; border-radius: 4px; text-transform: uppercase; margin-right: 0.5rem; }
    .badge.added { background: rgba(34, 197, 94, 0.2); color: #4ade80; }
    .badge.removed { background: rgba(239, 68, 68, 0.2); color: #f87171; }
    .badge.modified { background: rgba(245, 158, 11, 0.2); color: #fbbf24; }
    .table-item { background: #0f172a; border: 1px solid #334155; border-radius: 6px; margin-bottom: 0.75rem; padding: 1rem; }
    .table-item h3 { margin: 0 0 0.5rem 0; font-size: 1rem; color: #f1f5f9; }
    .row { font-family: Consolas, monospace; font-size: 0.85rem; padding: 0.25rem 0; }
    .row.added { color: #4ade80; }
    .row.removed { color: #f87171; }
    .row.mod { color: #fbbf24; }
  </style>
</head>
<body>
  <div class="container">
    <h1>PostgreSQL Schema Diff Report</h1>
    <div class="meta">Base: <strong>${baseName}</strong> &bull; Target: <strong>${targetName}</strong> &bull; Generated: ${dateStr}</div>
    <div class="cards">
      <div class="card"><strong>${s.total_changes}</strong><span>Total Changes</span></div>
      <div class="card added"><strong>${s.tables_added}</strong><span>Tables Added</span></div>
      <div class="card removed"><strong>${s.tables_removed}</strong><span>Tables Removed</span></div>
      <div class="card modified"><strong>${s.tables_modified}</strong><span>Tables Modified</span></div>
      <div class="card added"><strong>${s.columns_added}</strong><span>Cols Added</span></div>
      <div class="card removed"><strong>${s.columns_removed}</strong><span>Cols Removed</span></div>
      <div class="card modified"><strong>${s.columns_modified}</strong><span>Cols Modified</span></div>
    </div>
    ${diff.tables.modified.length ? `<div class="section"><h2>Modified Tables (${diff.tables.modified.length})</h2>${modifiedRows}</div>` : ""}
    ${diff.tables.added.length ? `<div class="section"><h2>Added Tables (${diff.tables.added.length})</h2>${addedRows}</div>` : ""}
    ${diff.tables.removed.length ? `<div class="section"><h2>Removed Tables (${diff.tables.removed.length})</h2>${removedRows}</div>` : ""}
  </div>
</body>
</html>`;
}

type Tab = "modified" | "added" | "removed" | "other";

export default function ComparePage() {
  const { jobs } = useWorkspace();
  const toast = useToast();
  const completedJobs = jobs.filter((j) => j.status === "completed");

  const [baseId, setBaseId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [result, setResult] = useState<SchemaDiffResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("modified");
  const [filterQuery, setFilterQuery] = useState("");
  const [schemaFilter, setSchemaFilter] = useState("all");
  const [otherTypeFilter, setOtherTypeFilter] = useState("all");
  const [breakingOnly, setBreakingOnly] = useState(false);

  const runDiff = useCallback(async () => {
    if (!baseId || !targetId) return;
    if (baseId === targetId) {
      setError("Base and target jobs must be different.");
      toast.warning("Base and target jobs must be different.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await api.diff(baseId, targetId);
      setResult(data);
      setActiveTab("modified");
      toast.success("Schema comparison completed.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Diff failed.";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [baseId, targetId, toast]);

  const swap = () => {
    setBaseId(targetId);
    setTargetId(baseId);
    setResult(null);
    setError(null);
  };

  const baseJob = completedJobs.find((j) => j.job_id === baseId);
  const targetJob = completedJobs.find((j) => j.job_id === targetId);
  const baseName = baseJob ? prettyJobName(baseJob) : baseId;
  const targetName = targetJob ? prettyJobName(targetJob) : targetId;

  const handleExportJson = () => {
    if (!result) return;
    const jsonStr = JSON.stringify(result, null, 2);
    downloadText(`schema-diff-${baseId}-vs-${targetId}.json`, jsonStr, "application/json");
    toast.success("Schema diff exported as JSON.");
  };

  const handleExportHtml = () => {
    if (!result) return;
    const html = buildHtmlReport(result, baseName, targetName);
    downloadText(`schema-diff-report-${baseId}-vs-${targetId}.html`, html, "text/html");
    toast.success("Schema diff report exported as HTML.");
  };

  const needle = filterQuery.trim().toLowerCase();

  const schemaOptions = useMemo(() => {
    if (!result) return [];
    return Array.from(new Set([
      ...result.schemas.added,
      ...result.schemas.removed,
      ...result.schemas.common,
      ...result.tables.added.map((t) => t.schema || "public"),
      ...result.tables.removed.map((t) => t.schema || "public"),
      ...result.tables.modified.map((t) => t.schema || "public"),
      ...result.other_objects.added.map((o) => o.schema || "public"),
      ...result.other_objects.removed.map((o) => o.schema || "public"),
    ])).sort();
  }, [result]);

  const otherTypeOptions = useMemo(() => {
    if (!result) return [];
    return Array.from(new Set([...result.other_objects.added, ...result.other_objects.removed].map((o) => o.type))).sort();
  }, [result]);

  const tableMatches = useCallback((table: { schema?: string | null; name: string }) => {
    const schema = table.schema || "public";
    if (schemaFilter !== "all" && schema !== schemaFilter) return false;
    return !needle || table.name.toLowerCase().includes(needle) || schema.toLowerCase().includes(needle);
  }, [needle, schemaFilter]);

  const isBreakingTable = useCallback((table: DiffTableChange) => {
    return table.columns.removed.length > 0 || table.columns.modified.some((col) => col.type_changed || col.nullability_changed) || Boolean(table.primary_key_change) || table.foreign_keys.removed.length > 0;
  }, []);

  const objectMatches = useCallback((object: { type: string; schema?: string | null; name: string }) => {
    const schema = object.schema || "public";
    if (schemaFilter !== "all" && schema !== schemaFilter) return false;
    if (otherTypeFilter !== "all" && object.type !== otherTypeFilter) return false;
    return !needle || object.name.toLowerCase().includes(needle) || schema.toLowerCase().includes(needle) || object.type.toLowerCase().includes(needle);
  }, [needle, otherTypeFilter, schemaFilter]);

  const filteredModified = useMemo(() => {
    if (!result) return [];
    return result.tables.modified.filter((table) => tableMatches(table) && (!breakingOnly || isBreakingTable(table)));
  }, [breakingOnly, isBreakingTable, result, tableMatches]);

  const filteredAdded = useMemo(() => {
    if (!result) return [];
    return result.tables.added.filter(tableMatches);
  }, [result, tableMatches]);

  const filteredRemoved = useMemo(() => {
    if (!result) return [];
    return result.tables.removed.filter(tableMatches);
  }, [result, tableMatches]);

  const filteredOtherAdded = useMemo(() => result?.other_objects.added.filter(objectMatches) || [], [objectMatches, result]);
  const filteredOtherRemoved = useMemo(() => result?.other_objects.removed.filter(objectMatches) || [], [objectMatches, result]);

  const s = result?.summary;

  return (
    <div className="compare-page">
      <section className="compare-header">
        <div>
          <span className="eyebrow">Analysis</span>
          <h2>Schema Diff</h2>
          <p>Select two completed jobs and compare their schemas side-by-side.</p>
        </div>
      </section>

      <section className="compare-pickers panel-card">
        <div className="picker-group">
          <label>Base (before)</label>
          <select
            aria-label="Base job" value={baseId}
            onChange={(e) => {
              setBaseId(e.target.value);
              setResult(null);
              setError(null);
              setSchemaFilter("all");
              setOtherTypeFilter("all");
              setBreakingOnly(false);
            }}
          >
            <option value="">Select job</option>
            {completedJobs.map((j) => (
              <option key={j.job_id} value={j.job_id}>
                {prettyJobName(j)}
              </option>
            ))}
          </select>
        </div>

        <button
          className="tool-button swap-btn"
          onClick={swap}
          title="Swap base and target"
          disabled={!baseId && !targetId}
          type="button"
        >
          Swap
        </button>

        <div className="picker-group">
          <label>Target (after)</label>
          <select
            aria-label="Target job" value={targetId}
            onChange={(e) => {
              setTargetId(e.target.value);
              setResult(null);
              setError(null);
            }}
          >
            <option value="">Select job</option>
            {completedJobs.map((j) => (
              <option key={j.job_id} value={j.job_id}>
                {prettyJobName(j)}
              </option>
            ))}
          </select>
        </div>

        <button
          className="tool-button primary"
          onClick={() => void runDiff()}
          disabled={!baseId || !targetId || baseId === targetId || loading}
          type="button"
        >
          {loading ? "Comparing..." : "Compare"}
        </button>
      </section>

      {completedJobs.length < 2 && !loading && (
        <div className="empty-state compare-empty">
          <p>You need at least two completed jobs to compare schemas.</p>
          <p>
            Go to the <strong>Database Schema Splitter</strong> to process some dumps first.
          </p>
        </div>
      )}

      {baseId && baseId===targetId && <p role="status">Select two different jobs.</p>}
      {error && <div className="diff-error">{error}</div>}
      {loading && <div className="diff-loading">Analyzing schemas...</div>}

      {result && s && (
        <>
          <section className="diff-summary-grid">
            <SummaryCard label="Total changes" value={s.total_changes} variant="neutral" />
            <SummaryCard label="Tables added" value={s.tables_added} variant="added" />
            <SummaryCard label="Tables removed" value={s.tables_removed} variant="removed" />
            <SummaryCard label="Tables modified" value={s.tables_modified} variant="modified" />
            <SummaryCard label="Columns added" value={s.columns_added} variant="added" />
            <SummaryCard label="Columns removed" value={s.columns_removed} variant="removed" />
            <SummaryCard label="Columns modified" value={s.columns_modified} variant="modified" />
            <SummaryCard label="Schemas added" value={s.schemas_added} variant="added" />
            <SummaryCard label="Schemas removed" value={s.schemas_removed} variant="removed" />
          </section>

          {s.total_changes === 0 && (
            <div className="diff-zero-changes">
              No schema differences detected between the two jobs.
            </div>
          )}

          {s.total_changes > 0 && (
            <section className="diff-results">
              <div className="diff-action-bar">
                <div className="diff-tabs">
                  <button
                    className={activeTab === "modified" ? "active" : ""}
                    onClick={() => setActiveTab("modified")}
                    type="button"
                  >
                    Modified <span className="tab-count">{filteredModified.length}</span>
                  </button>
                  <button
                    className={activeTab === "added" ? "active" : ""}
                    onClick={() => setActiveTab("added")}
                    type="button"
                  >
                    Added Tables <span className="tab-count">{filteredAdded.length}</span>
                  </button>
                  <button
                    className={activeTab === "removed" ? "active" : ""}
                    onClick={() => setActiveTab("removed")}
                    type="button"
                  >
                    Removed Tables <span className="tab-count">{filteredRemoved.length}</span>
                  </button>
                  <button
                    className={activeTab === "other" ? "active" : ""}
                    onClick={() => setActiveTab("other")}
                    type="button"
                  >
                    Other Objects{" "}
                    <span className="tab-count">
                      {filteredOtherAdded.length + filteredOtherRemoved.length}
                    </span>
                  </button>
                </div>

                <div className="diff-exports">
                  <input
                    type="text"
                    className="diff-filter-input"
                    placeholder="Search object or schema..."
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                  />
                  <select className="diff-filter-select" value={schemaFilter} onChange={(e) => setSchemaFilter(e.target.value)}>
                    <option value="all">All schemas</option>
                    {schemaOptions.map((schema) => <option key={schema} value={schema}>{schema}</option>)}
                  </select>
                  {activeTab === "other" && (
                    <select className="diff-filter-select" value={otherTypeFilter} onChange={(e) => setOtherTypeFilter(e.target.value)}>
                      <option value="all">All object types</option>
                      {otherTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}
                    </select>
                  )}
                  {activeTab === "modified" && (
                    <label className="diff-check-filter"><input type="checkbox" checked={breakingOnly} onChange={(e) => setBreakingOnly(e.target.checked)} /> Breaking only</label>
                  )}
                  <button className="tool-button" onClick={() => { setFilterQuery(""); setSchemaFilter("all"); setOtherTypeFilter("all"); setBreakingOnly(false); }} type="button">Clear Filters</button>
                  <button
                    className="tool-button"
                    onClick={handleExportJson}
                    title="Export raw JSON diff"
                    type="button"
                  >
                    Export JSON
                  </button>
                  <button
                    className="tool-button primary"
                    onClick={handleExportHtml}
                    title="Export styled HTML report"
                    type="button"
                  >
                    Export HTML Report
                  </button>
                </div>
              </div>

              <div className="diff-tab-content">
                {activeTab === "modified" &&
                  (filteredModified.length ? (
                    filteredModified.map((t) => <ModifiedTableCard key={t.id} table={t} />)
                  ) : (
                    <div className="empty-state">
                      {needle ? "No modified tables match filter." : "No modified tables."}
                    </div>
                  ))}
                {activeTab === "added" &&
                  (filteredAdded.length ? (
                    filteredAdded.map((t) => (
                      <div key={t.id} className="diff-table-card diff-added">
                        <div className="diff-table-header">
                          <span>
                            <span className="diff-badge added">+ table</span>{" "}
                            {qualifiedName(t.schema, t.name)}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="empty-state">
                      {needle ? "No added tables match filter." : "No tables added."}
                    </div>
                  ))}
                {activeTab === "removed" &&
                  (filteredRemoved.length ? (
                    filteredRemoved.map((t) => (
                      <div key={t.id} className="diff-table-card diff-removed">
                        <div className="diff-table-header">
                          <span>
                            <span className="diff-badge removed">- table</span>{" "}
                            {qualifiedName(t.schema, t.name)}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="empty-state">
                      {needle ? "No removed tables match filter." : "No tables removed."}
                    </div>
                  ))}
                {activeTab === "other" &&
                  (filteredOtherAdded.length === 0 &&
                  filteredOtherRemoved.length === 0 ? (
                    <div className="empty-state">No other object changes.</div>
                  ) : (
                    <>
                      {filteredOtherAdded.map((o, i) => (
                        <div key={`add-${i}`} className="diff-table-card diff-added">
                          <div className="diff-table-header">
                            <span>
                              <span className="diff-badge added">+ {o.type}</span>{" "}
                              {qualifiedName(o.schema, o.name)}
                            </span>
                          </div>
                        </div>
                      ))}
                      {filteredOtherRemoved.map((o, i) => (
                        <div key={`rem-${i}`} className="diff-table-card diff-removed">
                          <div className="diff-table-header">
                            <span>
                              <span className="diff-badge removed">- {o.type}</span>{" "}
                              {qualifiedName(o.schema, o.name)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </>
                  ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}