import { api, browserRuntime } from "./api";
import { emptyUploadJob } from "./helpers";
import type { AuditReport, DumpObject, JobEvent, JobResponse, RestorePlan, SchemaIntelligencePayload, TreeNode, VisualizationPayload } from "./types";

interface Result {
  objects: DumpObject[];
  files: Record<string, string>;
  output_tree: TreeNode;
  navigator: TreeNode;
  visualization: VisualizationPayload;
  schema_intelligence: SchemaIntelligencePayload;
  audit: AuditReport;
  plan: RestorePlan;
  restore: Record<string, string>;
  manifest: object;
  schema_index: object;
  statistics: { warning_count: number; counts_by_type: object; counts_by_schema: object };
}
interface Entry {
  file: File;
  job: JobResponse;
  events: JobEvent[];
  result?: Result;
  zip?: Blob;
}

const jobs = new Map<string, Entry>();
const now = () => new Date().toISOString();
const limit = 100 * 1024 * 1024;

function entry(id: string) {
  const item = jobs.get(id);
  if (!item) throw Error("Job no longer available.");
  return item;
}

function result(id: string) {
  const data = entry(id).result;
  if (!data) throw Error("Split has not completed.");
  return data;
}

function update(item: Entry, patch: Partial<JobResponse>) {
  const job = { ...item.job, ...patch };
  item.events.push({ id: item.events.length + 1, job_id: job.job_id, created_at: now(),
    level: job.status === "failed" ? "error" : "info", stage: job.stage, message: job.current_step, metadata: {} });
  if (job.started_at) job.duration_seconds = (Date.now() - Date.parse(job.started_at)) / 1000;
  job.events_count = item.events.length;
  item.job = job;
  if (job.status !== "running") window.dispatchEvent(new CustomEvent("split-status", { detail: job.job_id }));
}

export function installWorkspace(status: (message: string) => void) {
  let worker: Worker;
  let ready = false;
  let fields: Partial<Result> = {};
  let running: Entry | undefined;

  function fail(message: string) {
    if (running) {
      running.result = undefined;
      fields = {};
      update(running, { archive_pending: false, status: "failed", stage: "failed", current_step: message, message, finished_at: now() });
      running = undefined;
    } else status(message);
  }

  function init() {
    ready = false;
    status("Loading browser engine…");
    worker = new Worker(new URL("./worker.js?v=2", document.baseURI), { type: "module" });
    worker.onerror = () => {
      const restart = !!running;
      fail("Browser engine stopped. Refresh to reload.");
      if (restart) init();
    };
    worker.onmessage = ({ data }) => {
      if (data.ready) {
        ready = true;
        status("Ready · This tab only");
      } else if (data.error) fail(data.error);
      else if (running && typeof data === "string") {
        const [progress_percent, stage, current_step, bytes, count] = JSON.parse(data);
        update(running, { progress_percent, stage, current_step, processed_bytes: bytes ?? running.job.processed_bytes,
          objects_processed: count ?? running.job.objects_processed });
      } else if (running && data.key) {
        if (data.key === "files") Object.assign(fields.files ??= {}, data.value);
        else Object.assign(fields, { [data.key]: data.value });
      } else if (running && data.complete) {
        const output = fields as Result;
        fields = {};
        running.result = output;
        update(running, { status: "completed", archive_pending: true, stage: "archiving", current_step: "Results ready · Preparing ZIP",
          processed_bytes: running.file.size, progress_percent: 96, object_count: output.objects.length,
          objects_processed: output.objects.length, warning_count: output.statistics.warning_count });
      } else if (running && data.zip) {
        running.zip = new Blob([data.zip], { type: "application/zip" });
        update(running, { archive_pending: false, finished_at: now(), stage: "completed", progress_percent: 100, current_step: "Completed" });
        running = undefined;
      }
    };
    worker.postMessage("init");
  }

  function submit(file: File, id: string = crypto.randomUUID()) {
    if (!ready) throw Error("Wait for the browser engine to load.");
    if (running?.job.archive_pending) throw Error("Wait for the ZIP to finish before starting another job.");
    if (running) throw Error("Finish or cancel the current split first.");
    if (!jobs.has(id) && jobs.size >= 3) throw Error("Delete a previous job to make room for another split.");
    if (!file.size || file.size > limit) throw Error("Choose a nonempty SQL file up to 100 MiB.");
    const job = { ...emptyUploadJob(file.name), job_id: id, source_type: "browser", started_at: now(),
      file_size_bytes: file.size, stage: "preparing", current_step: "Reading local file" };
    running = { file, job, events: [] };
    jobs.set(id, running);
    worker.postMessage({ file });
    return job;
  }

  function cancel(item: Entry) {
    if (item !== running) return;
    fields = {};
    worker.terminate();
    running = undefined;
    update(item, { status: "cancelled", stage: "cancelled", current_step: "Cancelled", finished_at: now() });
    init();
  }

  browserRuntime.submit = submit;
  browserRuntime.download = url => {
    const [, , , id, action] = url.split("/");
    if (action === "manifest") {
      const r = result(id);
      const { counts_by_type, counts_by_schema } = r.statistics;
      const manifest = { summary: r.manifest, counts_by_type, counts_by_schema,
        navigator: r.navigator, schema_index: r.schema_index, restore: r.plan };
      return new Blob([JSON.stringify(manifest)], { type: "application/json" });
    }
    const zip = entry(id).zip;
    if (!zip) throw Error("Archive unavailable.");
    return zip;
  };

  Object.assign(api, {
    me: async () => ({ user_id: "browser", name: "This tab", email: "", created_at: now() }),
    capabilities: async () => ({ path_jobs: false, max_upload_bytes: limit, retention_hours: 0 }),
    jobs: async () => Array.from(jobs.values(), item => item.job).reverse(),
    job: async id => entry(id).job,
    events: async id => entry(id).events.slice(-200),
    tree: async id => ({ job_id: id, tree: result(id).output_tree, manifest: { navigator: result(id).navigator } }),
    visualization: async id => result(id).visualization,
    schemaIntelligence: async id => result(id).schema_intelligence,
    audit: async id => result(id).audit,
    restorePlan: async id => result(id).plan,
    restoreScript: async (id, mode, schema) => {
      const r = result(id);
      const script = r.plan.scripts?.find(s => s.mode === mode && (s.schema || "") === (schema || ""));
      if (!script) throw Error("Script unavailable.");
      return { ...script, job_id: id, sql: r.restore[script.path], metadata: script };
    },
    object: async (id, key) => {
      const obj = result(id).objects.find(o => o.object_id === key);
      if (!obj) throw Error("Object unavailable.");
      return obj;
    },
    source: async (id, key) => {
      const { path } = await api.object(id, key);
      const sql = path && result(id).files[path];
      return { object_id: key, path, sql };
    },
    search: async (id, query) => {
      const term = query.toLowerCase();
      const matches = result(id).objects.filter(o =>
        [o.name, o.schema, o.path, o.object_id, o.object_type].some(field => field?.toLowerCase().includes(term)));
      return { job_id: id, query, count: matches.length, items: matches.slice(0, 80), facets: {} };
    },
    control: async (id, action) => {
      const item = entry(id);
      if (action === "retry") return submit(item.file, id);
      cancel(item);
      return item.job;
    },
    deleteJob: async id => { cancel(entry(id)); jobs.delete(id); }
  } satisfies Partial<typeof api>);
  init();
}
