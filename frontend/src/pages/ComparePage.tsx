import { useState, useCallback } from "react";
import { useWorkspace } from "../contexts/AppContext";
import { api } from "../api";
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

function ModifiedTableCard({ table }: { table: DiffTableChange }) {
  const [expanded, setExpanded] = useState(true);
  const totalChanges =
    table.columns.added.length +
    table.columns.removed.length +
    table.columns.modified.length +
    (table.primary_key_change ? 1 : 0) +
    table.foreign_keys.added.length +
    table.foreign_keys.removed.length;

  return (
    <div className="diff-table-card">
      <button className="diff-table-header" onClick={() => setExpanded((v) => !v)}>
        <span className="diff-table-label">
          <span className="diff-badge modified">modified</span>
          {qualifiedName(table.schema, table.name)}
        </span>
        <span className="diff-table-meta">{totalChanges} change{totalChanges !== 1 ? "s" : ""} {expanded ? "▲" : "▼"}</span>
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

type Tab = "modified" | "added" | "removed" | "other";

export default function ComparePage() {
  const { jobs } = useWorkspace();
  const completedJobs = jobs.filter((j) => j.status === "completed");

  const [baseId, setBaseId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [result, setResult] = useState<SchemaDiffResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>("modified");

  const runDiff = useCallback(async () => {
    if (!baseId || !targetId) return;
    if (baseId === targetId) {
      setError("Base and target jobs must be different.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const data = await api.diff(baseId, targetId);
      setResult(data);
      setActiveTab("modified");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Diff failed.");
    } finally {
      setLoading(false);
    }
  }, [baseId, targetId]);

  const swap = () => {
    setBaseId(targetId);
    setTargetId(baseId);
    setResult(null);
    setError(null);
  };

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
          <select value={baseId} onChange={(e) => { setBaseId(e.target.value); setResult(null); setError(null); }}>
            <option value="">select job</option>
            {completedJobs.map((j) => (
              <option key={j.job_id} value={j.job_id}>{prettyJobName(j)}</option>
            ))}
          </select>
        </div>

        <button className="tool-button swap-btn" onClick={swap} title="Swap base and target" disabled={!baseId && !targetId}>
          swap
        </button>

        <div className="picker-group">
          <label>Target (after)</label>
          <select value={targetId} onChange={(e) => { setTargetId(e.target.value); setResult(null); setError(null); }}>
            <option value="">select job</option>
            {completedJobs.map((j) => (
              <option key={j.job_id} value={j.job_id}>{prettyJobName(j)}</option>
            ))}
          </select>
        </div>

        <button
          className="tool-button primary"
          onClick={() => void runDiff()}
          disabled={!baseId || !targetId || loading}
        >
          {loading ? "Comparing..." : "Compare"}
        </button>
      </section>

      {completedJobs.length < 2 && !loading && (
        <div className="empty-state compare-empty">
          <p>You need at least two completed jobs to compare schemas.</p>
          <p>Go to the <strong>Database Schema Splitter</strong> to process some dumps first.</p>
        </div>
      )}

      {error && <div className="diff-error">{error}</div>}
      {loading && <div className="diff-loading">Analysing schemas...</div>}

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
              <div className="diff-tabs">
                <button className={activeTab === "modified" ? "active" : ""} onClick={() => setActiveTab("modified")}>
                  Modified <span className="tab-count">{result.tables.modified.length}</span>
                </button>
                <button className={activeTab === "added" ? "active" : ""} onClick={() => setActiveTab("added")}>
                  Added Tables <span className="tab-count">{result.tables.added.length}</span>
                </button>
                <button className={activeTab === "removed" ? "active" : ""} onClick={() => setActiveTab("removed")}>
                  Removed Tables <span className="tab-count">{result.tables.removed.length}</span>
                </button>
                <button className={activeTab === "other" ? "active" : ""} onClick={() => setActiveTab("other")}>
                  Other Objects <span className="tab-count">{result.other_objects.added.length + result.other_objects.removed.length}</span>
                </button>
              </div>

              <div className="diff-tab-content">
                {activeTab === "modified" && (
                  result.tables.modified.length
                    ? result.tables.modified.map((t) => <ModifiedTableCard key={t.id} table={t} />)
                    : <div className="empty-state">No modified tables.</div>
                )}
                {activeTab === "added" && (
                  result.tables.added.length
                    ? result.tables.added.map((t) => (
                        <div key={t.id} className="diff-table-card diff-added">
                          <div className="diff-table-header">
                            <span><span className="diff-badge added">+ table</span> {qualifiedName(t.schema, t.name)}</span>
                          </div>
                        </div>
                      ))
                    : <div className="empty-state">No tables added.</div>
                )}
                {activeTab === "removed" && (
                  result.tables.removed.length
                    ? result.tables.removed.map((t) => (
                        <div key={t.id} className="diff-table-card diff-removed">
                          <div className="diff-table-header">
                            <span><span className="diff-badge removed">- table</span> {qualifiedName(t.schema, t.name)}</span>
                          </div>
                        </div>
                      ))
                    : <div className="empty-state">No tables removed.</div>
                )}
                {activeTab === "other" && (
                  result.other_objects.added.length === 0 && result.other_objects.removed.length === 0
                    ? <div className="empty-state">No other object changes.</div>
                    : <>
                        {result.other_objects.added.map((o, i) => (
                          <div key={`add-${i}`} className="diff-table-card diff-added">
                            <div className="diff-table-header">
                              <span><span className="diff-badge added">+ {o.type}</span> {qualifiedName(o.schema, o.name)}</span>
                            </div>
                          </div>
                        ))}
                        {result.other_objects.removed.map((o, i) => (
                          <div key={`rem-${i}`} className="diff-table-card diff-removed">
                            <div className="diff-table-header">
                              <span><span className="diff-badge removed">- {o.type}</span> {qualifiedName(o.schema, o.name)}</span>
                            </div>
                          </div>
                        ))}
                      </>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
