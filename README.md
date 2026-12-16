# PGSplit · PostgreSQL Dump Splitter

[![CI](https://github.com/Abhishek0918/PG-Dump-Splitter/actions/workflows/ci.yml/badge.svg)](https://github.com/Abhishek0918/PG-Dump-Splitter/actions/workflows/ci.yml)

PGSplit turns a plain-text PostgreSQL dump into **one SQL file per object**, a searchable schema map, and scripts for restoring the database. Inspect the dump locally without connecting to the source database or running its SQL.

[Docker quick start](#docker-quick-start) · [CLI](#command-line) · [Restore a dump](#restore-a-dump) · [Development](#development) · [Troubleshooting](#troubleshooting)

![PGSplit displaying the bookshop schema, with orders linked to customers and notes linked to orders](docs/images/bookshop-erd.png)

## Choose a deployment

- **Local workspace** uses the quick start below. Registration is open on loopback.
- **Private self-hosted MVP** uses the [production runbook](docs/operations.md). It has a separate volume, operator-managed accounts, HTTPS, cookie sessions, quotas and offline recovery. Use a single host with trusted users.

PGSplit is licensed under [Apache 2.0](LICENSE). See [third-party terms](THIRD_PARTY.md) and the [project website](https://abhishek0918.github.io/PG-Dump-Splitter/).

## GitHub distribution

The [MVP plan](docs/product-improvement-plan.md) keeps SQL processing on your machine. [GitHub Releases](https://github.com/Abhishek0918/PG-Dump-Splitter/releases/latest) provides checksums and a Compose file pinned to the published image digest. See the [maintainer release guide](docs/release.md).

On Linux amd64 or Docker Desktop with compatible Linux containers, start the public image with Docker. For offline use, download the release assets, verify SHA256SUMS, run `docker load -i pgsplit-linux-amd64.tar.gz` and replace `:latest` below with the loaded version tag (for example `:2.2.0`).

```sh
docker run -d --name pgsplit --restart unless-stopped --cap-drop ALL --security-opt no-new-privileges:true -p 127.0.0.1:8091:8091 -v pgsplit-data:/app/var ghcr.io/abhishek0918/pg-dump-splitter:latest
```

Open [localhost:8091](http://localhost:8091). This command creates a separate local data volume. Keep the loopback binding because local registration is open. Use `docker stop pgsplit` and `docker start pgsplit` to stop and resume. Back up the volume before upgrading.

## Docker quick start

Install Git and Docker with Compose v2 or later. On Windows, start Docker Desktop in Linux container mode. The image includes Python and the compiled web interface.

```sh
git clone https://github.com/Abhishek0918/PG-Dump-Splitter.git
cd PG-Dump-Splitter
docker compose up --build -d --wait
docker compose ps
```

When the service reports `healthy`, open **[PGSplit at localhost:8091](http://127.0.0.1:8091)** and create a workspace account.

### Explore the bookshop sample

1. Select **Try sample dump** on Home, then **Process Dump**. The example uses synthetic data.
2. Open **ERD** and select `shop.orders`. Follow its foreign key to `shop.customers` or choose **Inspect SQL** to read the table definition.
3. Open **Schema Health** and filter by critical findings. The `shop.notes` table deliberately lacks a primary key. Inspect its columns before choosing a key.
4. In **Restore Planner**, preview the full script and download the ZIP. Keep its directory structure intact when extracting it.

### Use your own database

Choose **New split** and drop a UTF-8, plain-text `.sql` file into the upload area. To create one, run the following with PostgreSQL client tools installed, replacing `mydb` with your database name.

```sh
pg_dump --format=plain --encoding=UTF8 --no-owner --file=mydb.sql mydb
```

Custom, directory, tar and compressed archives need conversion or decompression before upload. Renaming an archive to `.sql` does not convert it.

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
> Keep this configuration local. Registration is open, and uploads and generated archives may contain sensitive data. Use one application process per volume. Review the [hosted release plan](docs/hosted-release.md) before exposing the service to other users.

| Operation | Command |
| --- | --- |
| Follow logs | `docker compose logs -f --tail 100 pgsplit` |
| Stop and start again | `docker compose stop` then `docker compose start` |
| Rebuild after code or configuration changes | `docker compose up --build -d --wait` |
| Remove containers while keeping the volume | `docker compose down` |

**Avoid `docker compose down -v`** unless you intend to delete the workspace volume, including accounts and stored jobs.

## Command line

Use the CLI for scripted processing or files above the web upload limit. It requires Python 3.12 or later. Run these commands from the repository root.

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
| Port 8091 is occupied | Stop the native API or the existing Compose service before starting the other one. |
| The UI is missing or outdated | Rebuild with `docker compose up --build -d --wait`. For native development, use Vite on port 5173. |
| An upload fails | Check the size, UTF-8 encoding, available disk space and queue capacity. Make sure each `COPY ... FROM stdin` block ends with `\.` on its own line. |
| Jobs disappeared | Check the signed-in account, storage volume and retention window. Docker and native development use separate stores. |

For implementation details, see the [architecture notes](docs/architecture.md). The [release plan](docs/hosted-release.md) tracks work toward hosted deployment.
