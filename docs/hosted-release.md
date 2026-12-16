# PGSplit architecture review and hosted release plan

Historical proposal. The [current MVP plan](product-improvement-plan.md) replaces the hosted launch with local Docker distribution through GitHub.

Reviewed version 2.2.0 at commit `4b8e405` on 14 December 2026. This is a source review and proposed backlog. Runtime behavior, performance and deployment remain unverified.

## Release decision

Ship two experiences from the same repository.

1. **Public demo on GitHub Pages.** Let a visitor explore a synthetic database, inspect a dependency, understand a health finding and preview restore order without signing up. Publish only generated sample data and static assets. No file picker, live API, credentials or real dumps.
2. **Working application linked from GitHub.** Start with an invite-only service on one persistent Linux host. Serve React and FastAPI at one HTTPS origin. Keep CLI and local Docker support for users whose dumps must stay on their machines. Link the demo, application and self-hosting instructions prominently in the README.

[GitHub Pages hosts static content](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages). The existing Python server, persistent jobs and file processing require compute elsewhere. If GitHub-only hosting is mandatory, limit the first launch to the demo and a downloadable release. A fully functional browser-only splitter would require a separate feasibility study for local processing, memory and file APIs.

## Current architecture

```mermaid
flowchart TD
  UI[React 19 / Vite / BrowserRouter] -->|Bearer token and HTTP| API[FastAPI]
  API --> Auth[Auth and sessions]
  Auth --> DB[(SQLite)]
  API --> Service[SplitterService]
  Service --> DB
  Service -->|Upload or server path| Runner[Two-thread executor / DumpAnalysisRunner]
  Runner --> DB
  Runner --> Engine[DumpSplitterEngine]
  CLI[Typer CLI] --> Engine
  Engine --> Parser[Lexer / parser / object detection / extractors]
  Parser --> Writer[Object SQL files]
  Engine --> Graph[Dependencies / foreign keys / restore order]
  Graph --> Outputs[Catalog / graph / intelligence / restore assets]
  Writer --> Disk[(Job directory)]
  Outputs --> Disk
  Runner -->|ZIP| Disk
  Service -->|Preview / audit / compare / download| Disk
```

| Area | Existing behavior | Consequence for the product |
| --- | --- | --- |
| [Client](../frontend/src/App.tsx) | Dashboard, splitter, comparison, migration and profile pages. SplitterPage polls every second. Vite proxies development traffic. | Keep relative API URLs in production. Add backoff, stop polling on terminal states and avoid loading large panels until opened. |
| [API](../backend/pgsplit/api/routes.py) | Serves SPA and authenticated job endpoints. Auth stores hashed session identifiers with expiry. Client keeps bearer tokens in browser storage. | Preserve ownership checks and test them across every artifact. Separate public response fields from internal job records. |
| [Service](../backend/pgsplit/core/service.py) | Copies uploads in 1 MiB chunks, submits background work and reads generated artifacts. SQLite tracks users, sessions, job state, events and objects. | Upload, processing and storage have independent capacity limits. Database backup alone cannot recover downloads. |
| [Engine](../backend/pgsplit/core/engine.py) | Writes SQL per object, clears statement text, retains metadata, builds dependencies, catalog, ERD data, schema intelligence and restore manifests. | Keep this shared Python core. Memory still grows with the biggest statement and object count. |
| [Runner](../backend/pgsplit/core/job_runner.py) | Saves objects, archives output and marks completion. Exceptions become failed jobs. | A process restart can lose in-memory work. Publishing output and marking completion need recovery tests. |
| [Analysis](../backend/pgsplit/audit/engine.py) | Audit uses SQL and metadata. Diff compares two completed jobs using schema intelligence and object lists. | Explain incomplete checks and distinguish structural changes from row changes. Verify both jobs belong to the caller. |
| [Migration planner](../frontend/src/components/DataMigration.tsx) | Generates RDS command templates and a checklist. | Label it as guidance. Keep direct database execution outside the first release. |
| [Delivery](../.github/workflows/ci.yml) | Python tests, compilation and TypeScript/Vite build run on pushes and PRs. | No image boot test, browser journey, release publication or deployment step in this workflow. |

## Ordered implementation backlog

Each row is a reviewable change with a release test. P0 blocks uploading real data to a shared host. The synthetic demo can proceed independently.

| ID | Change and evidence | Acceptance test |
| --- | --- | --- |
| P0.1 | Fix the [Docker build](../deploy/Dockerfile). The wheel is installed into site-packages while routes derive the UI from `__file__.parents[3]`. The image puts the UI at `/app/frontend/dist`. Pass an explicit static directory, validate it at startup in hosted mode and keep a local fallback. Use npm ci, lock Python dependencies, separate test tools, run as a non-root user and assign volume permissions. | Boot the final image without a source mount. Load login and refresh a nested route. Verify JS/CSS content types and a rendered page. The fallback HTML and /health can both return 200 without a working UI. |
| P0.2 | Create an explicit hosted config and pass it to `serve --config`. [Defaults](../backend/pgsplit/core/config.py) permit path jobs with no roots and a 2 GiB upload limit. The current image command supplies no config. Disable server paths, hide the UI option and fail startup on unsafe hosted settings. Remove source, archive and output paths from public responses. | Hosted path requests fail before filesystem access. Local CLI still accepts paths. API snapshots contain no host directories. |
| P0.3 | Repair `audit_job` in core/service.py. It calls nonexistent `self.get_object_source` and catches every exception. Use `read_object_source` for relevant DDL only. Surface missing evidence and save a versioned report once per completed job. | Split a fixture with an inline primary key and a table without one. Verify the precise finding through HTTP. Remove a required file and verify an incomplete report. Never read COPY data for DDL checks. |
| P0.4 | Limit registration to invited users, rate-limit authentication and submissions, enforce HTTPS and session revocation. Consider same-origin HttpOnly Secure cookies with CSRF protection. Apply owner checks centrally to both sides of diff and every read, delete and download. | Two-account browser/API suite covers expired sessions, logout, denied cross-account access and valid owner downloads. No SQL, filenames, passwords or tokens in logs. |
| P0.5 | Implement storage cleanup. Current delete delegates to SQLite. Track uploaded originals, job trees, archives and temporary files. Mark deleting, revoke access, clean owned files and finalize records with retry. Never delete a user-supplied path source. | Delete completed and failed jobs, retry after interrupted cleanup, verify disk usage drops and unrelated files survive. Show expiry before upload. Test backup expiry separately. |
| P0.6 | Bound admission before multipart spooling at the proxy and again during copy. Limit queued jobs, per-user bytes, time and temporary disk. [Lexer](../backend/pgsplit/parser/lexer.py) buffers entire COPY blocks. Combined restore and previews also read whole files. Stream COPY to disk, copy restore chunks, cap previews and skip oversized artifacts until supported. | Benchmark a single large COPY, many small tables, long lines and simultaneous jobs. Record peak RSS, disk, duration and output checksums. Reject excess work cleanly without partial files. |
| P0.7 | Persist queued/running state transitions and reconcile interrupted jobs on startup. Add cancellation checkpoints during parsing, generation and archiving. Keep delete separate from cancel. Use attempt-specific temporary output and publish only after success. | Restart during each stage. No permanently running jobs, duplicate outputs or downloads of partial ZIPs. A cancelled job releases its quota. |
| P0.8 | Verify restore fidelity using trusted synthetic fixtures in isolated disposable PostgreSQL instances. Cover quoted identifiers, multiple schemas, overloaded functions, cyclic FKs, sequences, triggers, COPY, comments, dollar quoting and truncated input. | Dump, split, restore with errors fatal, compare normalized schema, row counts, representative values and sequence state. Report unsupported statements explicitly. Never execute customer SQL on the web host. |

## Product milestones

**First public preview.** Generate a small synthetic orders database with two schema versions. Add a fixture-backed client behind the same interface as live requests. Configure Vite base and router for the Pages project path, use hash navigation for the demo and verify a copied deep link. Show sample provenance and disable live actions. Include a guided path from a missing key to the affected table and restore step. Check keyboard access, responsive layout and error states.

**Private beta after P0.** Start with plain-text PostgreSQL .sql only. Explain how to export compatible input and route sensitive workloads to local usage. Show size, expiry, progress stage, warnings, cancellation, retry and deletion status. Present restore prerequisites, unresolved dependencies and validation steps beside downloads. Add browser tests for job switching, refresh, failed uploads, audit navigation and comparison. Keep the existing [product plan](product-improvement-plan.md) as feature history.

**Public availability.** Publish supported PostgreSQL versions based on passing fixtures, retention terms, support contact, incident procedure, changelog and a license chosen by the owner. Add account recovery, abuse controls and a tested cleanup dashboard. Track time to first successful split, completion rate, queue age, peak memory, disk headroom and overdue deletions without collecting SQL or schema names.

## GitHub delivery and operations

1. **Pull requests** run the existing Python suite, clean frontend build, fixture restore checks, image smoke test and browser journey. Keep deployment credentials out of PR jobs. Exclude private dumps, environment files and generated outputs from Git and build contexts. Review tracked files before making the repository public.
2. **Release tags** build once and [publish a Docker image via GitHub Actions](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images) to `ghcr.io/abhishek0918/pg-dump-splitter`. Tag with version and commit, record the immutable digest, scan dependencies and attach checksums and release notes. Restrict package write permission to publication.
3. **Staging** deploys that digest to a single Linux host behind HTTPS. Route traffic internally to port 8091. Mount persistent storage at `/app/var`, run one application process and keep temporary uploads on monitored storage. Add readiness checks for DB access, writable directories, free space and UI assets. Keep /health for liveness.
4. **Promotion** uses a protected production environment and a separate volume. Drain work, snapshot consistent database and artifact state, run versioned migrations, deploy the tested digest and repeat the synthetic journey. Deploy Pages separately from an allowlisted static output directory.
5. **Rollback** pauses submissions, restores the previous digest and verifies readiness and existing downloads. If migrations are incompatible, restore the matched snapshot in isolation and reconcile newer jobs and deletion requests before reopening. Rehearse on staging.

### Suggested pilot limits

Start with one active job, two waiting jobs, 25 MiB per upload and a 24-hour artifact lifetime. These are proposed policy values, not measured capacity. Remove originals promptly after processing. Account for multipart temporary storage, copied input, split SQL, combined restore, ZIP and backups. Measure worst-case expansion before raising limits. Alert on low disk, stalled work, repeated failures and cleanup lag. Pause admission when headroom is insufficient.

### When to scale

Keep the modular monolith for the pilot. When jobs must survive independent web deploys or queue age exceeds the agreed target, move the existing runner into isolated workers with durable claims, retries and heartbeats. Before adding replicas, migrate SQLite metadata to PostgreSQL and local artifacts to private object storage with short-lived authorized downloads. Validate migration counts and file checksums. Revisit the [AWS proposal](aws-microservices-plan.md) only when workload and operating cost justify additional services.

## Definition of a working release

From a fresh browser on another machine, follow the README link, sign in, upload a supported sample, refresh during processing, inspect SQL and dependencies, review an accurate audit, compare revisions and download a verified restore bundle. Restart the service and confirm the completed job survives. Delete it, verify artifacts are gone and confirm a second account never had access. Save the release digest, test results, resource measurements and rollback rehearsal with the release record.
