export type JobStatus = "queued" | "running" | "completed" | "failed" | string;

export interface JobResponse {
  job_id: string;
  source_path: string;
  source_type: string;
  input_name: string;
  status: JobStatus;
  message?: string | null;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  output_dir?: string | null;
  archive_pending?: boolean;
  archive_path?: string | null;
  object_count: number;
  warning_count: number;
  file_size_bytes: number;
  processed_bytes: number;
  progress_percent: number;
  stage: string;
  current_step: string;
  duration_seconds?: number | null;
  memory_bytes?: number | null;
  objects_processed: number;
  events_count: number;
}

export interface JobEvent {
  id: number;
  job_id: string;
  created_at: string;
  level: string;
  stage: string;
  message: string;
  metadata: Record<string, unknown>;
}

export interface DumpObject {
  object_id: string;
  object_type: string;
  schema?: string | null;
  name: string;
  path?: string | null;
  dependencies?: string[];
  attributes?: Record<string, unknown>;
  line_start?: number | null;
  line_end?: number | null;
}

export interface TreeNode {
  name: string;
  type?: string;
  kind?: string;
  icon?: string;
  path?: string;
  object_id?: string;
  object_type?: string;
  schema?: string | null;
  count?: number;
  children?: TreeNode[];
}

export interface TreePayload {
  job_id: string;
  tree?: TreeNode;
  manifest?: {
    navigator?: TreeNode;
    schemas?: string[];
    statistics?: Record<string, unknown>;
    [key: string]: unknown;
  };
}

export interface VisualizationPayload {
  erd?: {
    tables?: Array<{
      id: string;
      label: string;
      schema?: string | null;
      full_name?: string;
      column_count?: number;
      columns?: Array<{ name: string; data_type?: string; primary_key?: boolean; foreign_key?: boolean; not_null?: boolean; nullable?: boolean; unique?: boolean; default?: string | null }>;
    }>;
    relationships?: Array<{
      source_table: string;
      target_table: string;
      source_columns?: string[];
      target_columns?: string[];
      constraint_name?: string | null;
      type?: string;
    }>;
  };
  dependency_graph?: {
    nodes?: Array<{ id: string; label?: string; schema?: string | null; type?: string }>;
    edges?: Array<{ source: string; target: string; type?: string }>;
  };
}

export interface RestoreScript {
  script_name: string;
  path: string;
  mode: string;
  schema?: string | null;
  object_count: number;
  includes_data: boolean;
  warnings?: string[];
  objects?: string[];
}

export interface RestorePlan {
  job_id?: string;
  scripts?: RestoreScript[];
  schemas?: string[];
  warnings?: string[];
}

export interface RestoreScriptPayload {
  job_id: string;
  mode: string;
  schema?: string | null;
  script_name: string;
  path: string;
  sql: string;
  metadata: RestoreScript;
}

export interface SourcePayload {
  object_id: string;
  path?: string | null;
  sql?: string | null;
}

export interface SearchPayload {
  job_id: string;
  query: string;
  count: number;
  items: DumpObject[];
  facets: {
    by_type?: Record<string, number>;
    by_schema?: Record<string, number>;
  };
}

export interface SchemaIntelligencePayload {
  summary?: {
    schema_count?: number;
    object_count?: number;
    table_count?: number;
    column_count?: number;
    foreign_key_count?: number;
    view_count?: number;
    function_count?: number;
    index_count?: number;
    trigger_count?: number;
  };
  schemas?: Array<{
    name?: string | null;
    object_count: number;
    counts_by_type: Record<string, number>;
  }>;
  tables?: Array<{
    id: string;
    schema?: string | null;
    name: string;
    column_count: number;
    columns?: Array<Record<string, unknown>>;
    primary_key?: string[];
    foreign_keys?: Array<Record<string, unknown>>;
    inbound_references?: Array<Record<string, unknown>>;
    outbound_references?: Array<Record<string, unknown>>;
    dependent_objects?: Record<string, string[]>;
  }>;
  relationship_hotspots?: Array<{
    table: string;
    inbound_count: number;
    outbound_count: number;
    dependent_object_count: number;
  }>;
  counts_by_type?: Record<string, number>;
}

export type AuditSeverity = "critical" | "warning" | "optimization";

export interface AuditIssue {
  id: string;
  rule_id: string;
  severity: AuditSeverity;
  category: string;
  title: string;
  description: string;
  object_id: string;
  object_name: string;
  object_type: string;
  schema?: string | null;
  remediation: string;
  details?: Record<string, unknown>;
}

export interface AuditReport {
  job_id: string;
  summary: {
    score: number;
    grade: string;
    total_issues: number;
    critical_count: number;
    warning_count: number;
    optimization_count: number;
    passed_checks: number;
    total_checks: number;
  };
  issues: AuditIssue[];
  passed_rules: string[];
}

// ── Schema Diff ──────────────────────────────────────────────────────────────

export interface DiffColumnChange {
  name: string;
  data_type_from?: string | null;
  data_type_to?: string | null;
  type_changed: boolean;
  nullability_changed: boolean;
  nullable_from?: boolean | null;
  nullable_to?: boolean | null;
}

export interface DiffTableChange {
  id: string;
  schema?: string | null;
  name: string;
  has_changes: boolean;
  columns: {
    added: string[];
    removed: string[];
    modified: DiffColumnChange[];
  };
  primary_key_change?: {
    from: string[];
    to: string[];
  } | null;
  foreign_keys: {
    added: Array<Record<string, unknown>>;
    removed: Array<Record<string, unknown>>;
  };
}

export interface DiffSummary {
  total_changes: number;
  tables_added: number;
  tables_removed: number;
  tables_modified: number;
  columns_added: number;
  columns_removed: number;
  columns_modified: number;
  schemas_added: number;
  schemas_removed: number;
  other_objects_added: number;
  other_objects_removed: number;
}

export interface SchemaDiffResponse {
  base_job_id: string;
  target_job_id: string;
  base_job_name: string;
  target_job_name: string;
  summary: DiffSummary;
  schemas: {
    added: string[];
    removed: string[];
    common: string[];
  };
  tables: {
    added: Array<{ id: string; schema?: string | null; name: string }>;
    removed: Array<{ id: string; schema?: string | null; name: string }>;
    modified: DiffTableChange[];
  };
  other_objects: {
    added: Array<{ type: string; name: string; schema?: string | null }>;
    removed: Array<{ type: string; name: string; schema?: string | null }>;
  };
}
