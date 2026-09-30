<div align="center">

# 🐘 PGSplit Enterprise

**Enterprise-grade PostgreSQL dump analyzer with an interactive IDE-style UI**

[![CI](https://github.com/Abhishek0918/PG-Dump-Splitter/actions/workflows/ci.yml/badge.svg)](https://github.com/Abhishek0918/PG-Dump-Splitter/actions/workflows/ci.yml)
[![Python](https://img.shields.io/badge/Python-3.12%2B-blue?logo=python)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript)](https://typescriptlang.org)
[![License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

Upload a PostgreSQL dump → stream-parse it safely → explore every object, dependency, and restore path through a rich browser UI.

</div>

---

## ✨ What it does

| Feature | Description |
|---------|-------------|
| 🚀 **Streaming Parser** | Parses large plain-SQL dumps without loading them into memory |
| 🗂️ **Object Splitter** | Splits dumps into schemas, tables, views, functions, data, and more |
| 🔗 **Dependency Graph** | Visualises FK relationships and restore ordering as an interactive ERD |
| 📋 **Restore Planner** | Generates `full_restore.sql`, `schema_only.sql`, and `data_only.sql` scripts |
| 🔍 **Schema Intelligence** | Surfaces metrics, hotspots, schema stats, and object counts |
| 📊 **Schema Diff** | Compares two dump jobs side-by-side and highlights added/removed/modified objects |
| 🔐 **Auth & Sessions** | Multi-user support with per-user job isolation |
| 🖥️ **IDE-style UI** | React + Vite SPA served directly from FastAPI |

---

## 🏗️ Project Structure

```text
.
├── backend/
│   └── pgsplit/
│       ├── api/           # FastAPI routes & Pydantic schemas
│       ├── cli/           # Typer CLI commands
│       ├── core/          # Config, engine, service, catalog, validation
│       ├── diff/          # Schema diff engine
│       ├── parser/        # Streaming SQL parser & object detector
│       ├── extractor/     # Metadata & dependency extractors
│       ├── dependency/    # Dependency graph & restore ordering
│       ├── storage/       # SQLite store, migrations, job/object metadata
│       ├── writers/       # Split file, folder, and manifest writers
│       ├── models/        # Shared domain models
│       ├── restore/       # Restore script generation
│       └── visualization/ # ERD / dependency visualization payloads
├── frontend/
│   └── src/               # React 19 + TypeScript + Vite UI
├── tests/                 # Python test suite (pytest)
├── config/                # YAML config examples
├── docs/                  # Architecture & development notes
├── scripts/               # Helper scripts
├── deploy/                # Container / deployment scaffolding
└── var/                   # Runtime output & logs (git-ignored)
```

---

## 🚀 Quick Start (Step by Step)

> **Prerequisites:** Python 3.12+, Node.js 18+, npm, Git

### Step 1 — Clone the repository

```bash
git clone https://github.com/Abhishek0918/PG-Dump-Splitter.git
cd PG-Dump-Splitter
```

### Step 2 — Create and activate a Python virtual environment

**Windows (PowerShell):**
```powershell
py -3.12 -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
.\.venv\Scripts\Activate.ps1
```

**macOS / Linux:**
```bash
python3 -m venv .venv
source .venv/bin/activate
```

### Step 3 — Install Python dependencies

```bash
python -m pip install --upgrade pip
python -m pip install -e .
```

> `pyproject.toml` is the authoritative package definition. `requirements.txt` is kept for simple pip compatibility.

### Step 4 — Build the frontend

```bash
cd frontend
npm install
npm run build
cd ..
```

### Step 5 — Start the server

```bash
python -m pgsplit serve --host 127.0.0.1 --port 8091
```

### Step 6 — Open the app

```
http://127.0.0.1:8091
```

Register an account on first launch, then upload or point to a PostgreSQL dump file to start analyzing.

---

## 🛠️ Development Mode

Run the backend and frontend separately so that Vite HMR picks up your React changes instantly:

**Terminal 1 — Backend API:**
```bash
python -m pgsplit serve --host 127.0.0.1 --port 8091
```

**Terminal 2 — Frontend dev server:**
```bash
cd frontend
npm run dev
```

Open the Vite dev server at `http://127.0.0.1:5173` — it proxies `/api` requests to port `8091`.

> If `frontend/dist` is missing when running in production mode, FastAPI returns a setup page with build instructions.

---

## 🖥️ CLI Reference

```bash
# Validate a dump file
pgsplit validate /path/to/dump.sql

# Split a dump into objects
pgsplit split /path/to/dump.sql --output ./var/output

# Inspect the dependency graph
pgsplit graph ./var/output

# Generate restore scripts
pgsplit restore ./var/output --mode full

# Start the web UI & API server
pgsplit serve --host 127.0.0.1 --port 8091
```

The module entrypoint works equally well:
```bash
python -m pgsplit serve --host 127.0.0.1 --port 8091
```

---

## 📡 API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/auth/register` | Register a new user |
| `POST` | `/api/auth/login` | Log in and receive a session token |
| `POST` | `/api/auth/logout` | Invalidate the current session |
| `GET` | `/api/auth/me` | Get the authenticated user's profile |
| `POST` | `/api/jobs/path` | Start a job from a local dump path |
| `POST` | `/api/jobs/upload` | Upload a `.sql` file and start a job |
| `GET` | `/api/jobs` | List all jobs for the current user |
| `GET` | `/api/jobs/{job_id}` | Job status and progress |
| `GET` | `/api/jobs/{job_id}/events` | Job console event log |
| `GET` | `/api/jobs/{job_id}/objects` | Split object metadata |
| `GET` | `/api/jobs/{job_id}/search` | Search completed objects |
| `GET` | `/api/jobs/{job_id}/tree` | Output file tree |
| `GET` | `/api/jobs/{job_id}/source` | Object SQL source |
| `GET` | `/api/jobs/{job_id}/restore-plan` | Restore plan metadata |
| `GET` | `/api/jobs/{job_id}/restore-script` | Restore script content |
| `GET` | `/api/jobs/{job_id}/restore-download` | Download restore assets |
| `GET` | `/api/jobs/{job_id}/download` | Download split output as ZIP |
| `POST` | `/api/diff` | Compare two completed jobs (schema diff) |

> All endpoints except `/api/auth/register` and `/api/auth/login` require a `Bearer` token.

---

## 📂 Output Layout

After a job completes, the split output is structured as:

```text
var/output/<job_id>/
├── schemas/             # Per-schema DDL files
├── global/              # Global objects (roles, extensions)
├── data/                # Table data files
├── manifest/
│   ├── manifest.json
│   ├── objects.json
│   ├── dependency_graph.json
│   ├── restore_order.json
│   └── statistics.json
└── restore/
    ├── full_restore.sql
    ├── schema_only.sql
    ├── data_only.sql
    ├── post_data.sql
    └── restore_manifest.json
```

---

## ⚙️ Configuration

Create a YAML config file to restrict what the server accepts:

```yaml
# config/local.yaml
allow_path_jobs: true
allowed_path_roots:
  - "/data/pg-dumps"
max_upload_bytes: 2147483648   # 2 GB
```

Pass it at startup:
```bash
python -m pgsplit serve --config config/local.yaml
```

Runtime data is always written under `var/` which is git-ignored:
```
var/runtime/
var/output/
var/logs/
```

---

## ✅ Running Tests & Verification

```bash
# Run the full test suite
python -m pytest -q

# Compile-check all Python source
python -m compileall backend tests

# Type-check and build the frontend
cd frontend && npm run build
```

---

## 🔄 Troubleshooting

**Virtual environment broken after moving or renaming the project folder?**

Windows venv launchers store the absolute path at creation time. Recreate it:

```powershell
deactivate                               # skip if no venv is active
Remove-Item -Recurse -Force .\.venv
py -3.12 -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e .
```

**Folder path contains spaces?** Use quotes:
```powershell
& "C:\path with spaces\PG-Dump-Splitter\.venv\Scripts\python.exe" -m pgsplit --help
```

---

## 🗺️ Roadmap

| Sprint | Feature | Status |
|--------|---------|--------|
| Sprint 1 | Backend auth (register / login / sessions) | ✅ Done |
| Sprint 2 | Frontend auth (Bearer tokens, session hooks) | ✅ Done |
| Sprint 3 | Platform re-architecture (React Router v7, contexts, component library) | ✅ Done |
| Sprint 4 | Interactive ERD (pan / zoom, PK/FK badges, schema filter) | ✅ Done |
| Sprint 5 | Schema diff engine (`/api/diff` backend) | ✅ Done |
| Sprint 6 | Schema diff frontend UI (`/compare` page) | ✅ Done |
| Sprint 7 | 50% Performance & UI revamp (code splitting, toast system, drag-drop, job delete, HTML diff report) | ✅ Done |
| Future | Docker / Compose deployment | 📋 Planned |
| Future | AWS microservices split | 📋 Planned |

See [docs/aws-microservices-plan.md](docs/aws-microservices-plan.md) for the target enterprise architecture.

---

## 📄 License

MIT — see [LICENSE](LICENSE).
