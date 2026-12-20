# PGSplit · PostgreSQL Dump Splitter

[![CI](https://github.com/Abhishek0918/PG-Dump-Splitter/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Abhishek0918/PG-Dump-Splitter/actions/workflows/ci.yml)
[![Stable release](https://img.shields.io/badge/stable-v2.2.0-00776b)](https://github.com/Abhishek0918/PG-Dump-Splitter/releases/tag/v2.2.0)
[![License](https://img.shields.io/badge/license-Apache--2.0-245071)](LICENSE)

**Explore a PostgreSQL dump without running its SQL.** PGSplit splits a plain-text dump into individual SQL files, maps table relationships and prepares restore scripts. Your files stay on the computer running the app.

[Website](https://abhishek0918.github.io/PG-Dump-Splitter/) · [Install](#docker-quick-start) · [Walkthrough](#usage-guide) · [CLI](#command-line) · [Restore](#restore-a-dump) · [Troubleshooting](#troubleshooting)

![PGSplit 2.2.0 showing the orders table between customers and notes in the bookshop sample](site/diagram.png)

## [Open Splitter in your browser →](https://abhishek0918.github.io/PG-Dump-Splitter/app/)

No installation, login or database connection is required. Choose **Load bookshop sample** or drop a plain UTF-8 `.sql` file (up to 100 MiB), then select **Process Dump**. The first visit loads a WebAssembly Python runtime. Your SQL is processed inside a browser worker on your device.

Search objects, browse Output Files, explore the ERD and Dependency Graph, inspect SQL Preview, and review Restore Planner and Schema Health. Select **Download** to keep your split files and restore scripts. Up to three jobs stay in memory until you delete them, refresh or close the tab. The workspace opens while the ZIP finishes in the background. Large schemas need sufficient browser memory. For saved jobs, comparisons and local accounts, use Docker.

## Docker quick start

**[v2.2.0](https://github.com/Abhishek0918/PG-Dump-Splitter/releases/tag/v2.2.0) is the first stable release.** Install Docker Engine on Linux amd64 or use Docker Desktop with compatible Linux containers. Start Docker, then paste this single line into PowerShell or a shell. No registry sign-in, source checkout or local PostgreSQL server is required.

```sh
docker run -d --name pgsplit --restart unless-stopped --cap-drop ALL --security-opt no-new-privileges:true -p 127.0.0.1:8091:8091 -v pgsplit-data:/app/var ghcr.io/abhishek0918/pg-dump-splitter:2.2.0
```

1. Wait for `docker ps --filter name=pgsplit` to show `healthy`.
2. Open **[127.0.0.1:8091](http://127.0.0.1:8091)**. Choose **Sign up**, enter a name, email and password, then **Create Account**. This is a local account.
3. Select **Load bookshop sample** → **Process Dump**. The synthetic bookshop example has three tables and two relationships.

Keep the loopback address because registration is open. For a shared host, follow the [private HTTPS runbook](docs/operations.md) for operator-managed accounts, quotas and backups.

| Manage this container | Command |
| --- | --- |
| Check readiness | `docker ps --filter name=pgsplit` |
| Inspect startup problems | `docker logs --tail 100 pgsplit` |
| Stop or resume | `docker stop pgsplit` · `docker start pgsplit` |
| Remove after stopping, keeping data | `docker rm pgsplit` |

The `pgsplit-data` volume stores your workspace. Start an existing container instead of repeating `docker run`. Before upgrading, back up the stopped volume, review release notes and recreate the container with the new version and the same volume. Keep a compatible backup for rollback.

### Alternative installations

Choose **one** method per workspace. Compose uses its own project volume. All examples use port 8091.

<details>
<summary>Docker Compose or offline installation</summary>

Download `compose.release.yaml`, `pgsplit-linux-amd64.tar.gz`, `LICENSE`, `THIRD-PARTY.txt` and `SHA256SUMS` from [v2.2.0](https://github.com/Abhishek0918/PG-Dump-Splitter/releases/tag/v2.2.0) into one directory. Verify the files there with `sha256sum -c SHA256SUMS` on Linux or `shasum -a 256 -c SHA256SUMS` on macOS. On Windows, compare `Get-FileHash -Algorithm SHA256 ./*` against the listed hashes.

**Compose with network access** uses a registry image pinned by digest.

```sh
docker compose -f compose.release.yaml up -d --wait
docker compose -f compose.release.yaml ps
```

Stop it with `docker compose -f compose.release.yaml down`. Keep the same project directory to reuse the volume.

**Offline** — transfer the verified archive and load it on the target machine.

```sh
docker load -i pgsplit-linux-amd64.tar.gz
```

Then run the versioned `docker run` command above. Docker will use the loaded image.

</details>

<details>
<summary>Build the stable release from source</summary>

Install Git and Docker Compose v2. Omit `--branch v2.2.0` to work on the latest main branch.

```sh
git clone --branch v2.2.0 https://github.com/Abhishek0918/PG-Dump-Splitter.git
cd PG-Dump-Splitter
docker compose up --build -d --wait
docker compose ps
```

</details>

## Usage guide

### Follow the sample from schema to restore

1. In **ERD**, focus `shop.orders`. Follow `customer_id` to `shop.customers` and select **Inspect SQL** to read its definition.
2. In **Dependency Graph**, filter for `notes`. Open the matching object to see how it references orders.
3. In **Schema Health**, filter for critical findings. The sample's `shop.notes` lacks a primary key. Inspect the SQL before deciding whether a proposed key is appropriate.
4. In **Restore Planner**, select **Preview Script** and review order and prerequisites. Choose **Download Restore ZIP** and extract the whole archive. Use **Download** in the workspace for the split bundle.
5. Return to **Home** to search recent jobs. Reopen the job or delete it after saving the artifacts you need.

| Schema Health | Restore Planner |
| --- | --- |
| [![Health findings for the bookshop schema](site/health.png)](site/health.png) | [![Preview of the generated restore script](site/restore.png)](site/restore.png) |

### Use your own database

Choose **New split** and drop a UTF-8, plain-text `.sql` file into the upload area, then select **Process Dump**. To create one, run the following with PostgreSQL client tools installed, replacing `mydb` with your database name.

```sh
pg_dump --format=plain --encoding=UTF8 --no-owner --file=mydb.sql mydb
```

For custom, directory or tar archives, use `pg_restore --file=mydb.sql archive` with the archive path. Decompress gzipped SQL before uploading. Renaming an archive to `.sql` does not convert it.

| Task | Where to go |
| --- | --- |
| Find a function, table or view | Search the **Navigator** and open **SQL Preview**. |
| Check what depends on a table | Explore **Dependency Graph** or export the **ERD** as SVG. |
| Review changes between releases | Process two dumps, then select the before and after jobs in **Compare**. This compares schemas, not row data. |
| Investigate a failed split | Open the job console, review its last stage and retry while the input is available. |
| Plan an RDS migration | **Migration** generates command templates and a checklist. You run the commands separately. |

## Storage and limits

The [Compose service](compose.yaml) binds to `127.0.0.1:8091`. It stores accounts, sessions, job metadata and files in a named volume mounted at `/app/var`.

| [Docker configuration](config/hosted.yaml) | Default |
| --- | --- |
| Upload limit | 25 MiB per file |
| Processing capacity | One running job and two waiting |
| Finished job retention | 24 hours, with cleanup at startup and every five minutes |
| Server filesystem paths | Disabled |

Download important results before they expire. Deleting a finished job removes its managed files early. Cancel a running job before deleting it. After an unexpected restart, interrupted jobs are marked failed and can be retried.

> [!WARNING]
> Keep this configuration local. Registration is open, and uploads and generated archives may contain sensitive data. Use one application process per volume. For shared use, follow the [operations guide](docs/operations.md).

For a build from the source checkout, use these Compose commands.

| Operation | Command |
| --- | --- |
| Follow logs | `docker compose logs -f --tail 100 pgsplit` |
| Stop and start again | `docker compose stop` then `docker compose start` |
| Rebuild after code or configuration changes | `docker compose up --build -d --wait` |
| Remove containers while keeping the volume | `docker compose down` |

**Avoid `docker compose down -v`** unless you intend to delete the workspace volume, including accounts and stored jobs.

## Command line

Use the CLI for scripted processing or files above the web upload limit. It requires Python 3.12 or later. Clone the [repository](https://github.com/Abhishek0918/PG-Dump-Splitter) and run these commands from its root.

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e .
```

**macOS or Linux**

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
```

Try the [included SQL fixture](tests/fixtures/restore.sql). Choose a fresh output directory for each split.

```sh
python -m pgsplit validate tests/fixtures/restore.sql
python -m pgsplit split tests/fixtures/restore.sql --output var/demo
python -m pgsplit graph var/demo
python -m pgsplit restore var/demo --mode full
```

The `restore` command generates scripts and displays their order. It does **not** execute them. Run `python -m pgsplit --help` for the full command list.

### What the split produces

The CLI writes to the directory you choose. Web jobs expose the same output structure through the downloaded ZIP. A typical bundle contains these files.

```text
var/demo/
├── schemas/                  Per-schema object definitions
├── global/                   Objects outside a schema
├── data/                     COPY statements and rows
├── manifest/                 Object catalog, dependencies and restore order
├── combined_restore.sql      Combined SQL script
└── restore/
    ├── full_restore.sql
    ├── schema_only.sql
    ├── data_only.sql
    ├── post_data.sql
    └── restore_manifest.json
```

## Restore a dump

Only execute SQL from a trusted source. Review the generated plan, warnings, required roles and extensions first. A successful split alone does not guarantee a successful restore.

From the extracted bundle root, use `psql` against an **empty, disposable database**. The following example creates a database named `pgsplit_demo` on your configured PostgreSQL server.

```sh
createdb pgsplit_demo
psql -X -v ON_ERROR_STOP=1 -d pgsplit_demo -f restore/full_restore.sql
```

For the CLI example, change into `var/demo` before running those commands. The full script includes other files by relative path. Use either the full script or `combined_restore.sql` for a given restore. Running both against the same target can duplicate objects or data.

For the included fixture, verify that order 10 resolves to `banana`.

```sql
SELECT o.id, i.label
FROM demo.orders AS o
JOIN demo.items AS i ON i.id = o.item;
```

## Development

The [FastAPI backend](backend/pgsplit/api) and the CLI share the [split engine](backend/pgsplit/core/engine.py). A background worker writes SQL files and manifests to disk. SQLite tracks jobs, events, accounts and object metadata. The [React frontend](frontend/src) uses TypeScript and Vite.

### Run with live reload

Complete the [Python setup](#command-line) and install Node.js 22 with npm. Stop Compose first if it occupies port 8091. Run both terminals from the repository root.

**Terminal 1 · API** — use the activated Python environment.

```sh
python -m pgsplit serve --host 127.0.0.1 --port 8091 --config config/default.yaml
```

**Terminal 2 · Frontend**

```sh
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open [Vite on port 5173](http://127.0.0.1:5173). It proxies API calls to FastAPI. Browse the [interactive API reference](http://127.0.0.1:8091/docs) for request schemas and authentication requirements.

The [development profile](config/default.yaml) uses the checkout's `var/` directory, separate from Docker storage. It enables local path jobs with no directory restrictions and sets a 2 GiB upload limit. Use it only on a trusted machine.

### Run checks

```sh
python -m pytest -q
npm --prefix frontend run build
```

<details>
<summary>Browser tests with Playwright</summary>

The tests create accounts and jobs. Run them against a disposable instance on port 8092. Wait for the container to report `healthy` before starting the tests.

```sh
docker build -f deploy/Dockerfile -t pgsplit:ui-check .
docker run --rm -d --name pgsplit-ui-check -p 127.0.0.1:8092:8091 pgsplit:ui-check
docker ps --filter name=pgsplit-ui-check
```

```sh
cd frontend
npx playwright install chromium --only-shell
npm run test:e2e
cd ..
docker stop pgsplit-ui-check
```

The [CI workflow](.github/workflows/ci.yml) uses its own temporary Compose instance on port 8091.

</details>

<details>
<summary>PostgreSQL restore verification</summary>

With `initdb`, `pg_ctl`, `createdb` and `psql` on your PATH, run the following as a standard user.

```sh
python scripts/check_restore.py
```

The script starts a temporary PostgreSQL cluster and compares the original fixture, combined SQL and full restore script in separate databases.

</details>

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Docker cannot connect to the engine | Start Docker Desktop and confirm `docker version` lists a server. On Windows, restart if you just enabled WSL 2. |
| Port 8091 is occupied | Use `-p 127.0.0.1:8093:8091` with Docker and open port 8093. |
| The UI is missing or outdated | Rebuild with `docker compose up --build -d --wait`. For native development, use Vite on port 5173. |
| An upload fails | Check the size, UTF-8 encoding, available disk space and queue capacity. Make sure each `COPY ... FROM stdin` block ends with `\.` on its own line. |
| Jobs disappeared | Check the signed-in account, storage volume and retention window. Docker and native development use separate stores. |

## Project resources

[Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Release process](docs/release.md) · [Report an issue](https://github.com/Abhishek0918/PG-Dump-Splitter/issues)

PGSplit is licensed under [Apache 2.0](LICENSE). See [third-party terms](THIRD_PARTY.md) and the [v2.2.0 dependency notices](https://github.com/Abhishek0918/PG-Dump-Splitter/releases/download/v2.2.0/THIRD-PARTY.txt).
