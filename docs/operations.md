# Private self-hosted deployment

Target one host, one application process and a small group of trusted users. The default `compose.yaml` is a separate local development workspace with open registration. Never reuse its volume for this profile. The production service runs as UID 10001 with a read-only root, writable data volume, 256 MiB temporary filesystem, 1 GiB memory limit and two CPUs. Only Caddy publishes a host port. Do not publish port 8091 or attach untrusted containers to the internal network.

## Verify locally

Run from the repository root in PowerShell with Docker running. The automated check uses a disposable project name and generates a test account. Use a fresh project exclusively for testing.

```powershell
$env:COMPOSE_FILE = "compose.production.yaml"
$env:COMPOSE_PROJECT_NAME = "pgsplit-phase3-check"
$env:PGSPLIT_HOST = "localhost:9443"
$env:PGSPLIT_PORT = "9443"
docker compose up --build -d --wait --wait-timeout 120
docker compose ps
python scripts/check_production.py
```

Use the development Python environment from the README. The test reads Caddy's local CA from the proxy and verifies TLS for this process only. It checks closed registration, provisioning, cookies, upload, archive download, cross-origin rejection, deletion and logout. Local browsers may distrust this temporary CA. Avoid adding it to the system trust store. Stop the test project with `docker compose down`. Only remove volumes belonging to disposable projects.

### Optional private SQL test

Use a fresh PowerShell window. The following check uploads the file to a disposable Docker volume on this machine, compares the job with itself, verifies analysis endpoints and checks both ZIP archives. It does not execute the SQL. Only use a trusted local Docker context. Keep the file outside the repository. The cleanup removes all data in the uniquely named test project, including failed jobs.

```powershell
$env:COMPOSE_FILE = "compose.production.yaml"
$env:COMPOSE_PROJECT_NAME = "pgsplit-private-check"
$env:PGSPLIT_HOST = "localhost:9444"
$env:PGSPLIT_PORT = "9444"
$env:PGSPLIT_BIND = "127.0.0.1"
$env:PGSPLIT_TEST_SQL = "C:\private\example.sql"
try {
    docker compose up --build -d --wait --wait-timeout 120
    if ($LASTEXITCODE) { throw "Startup failed" }
    python scripts/check_production.py
    if ($LASTEXITCODE) { throw "Verification failed" }
} finally {
    docker compose down --volumes
    Remove-Item Env:PGSPLIT_TEST_SQL
}
```

## Configure a dedicated host

Use a fresh shell and a dedicated DNS hostname. Configure the following environment for the operator running Compose. Examples below use a POSIX shell.

```sh
export COMPOSE_FILE=compose.production.yaml
export COMPOSE_PROJECT_NAME=pgsplit-private
export PGSPLIT_HOST=split.example.org
export PGSPLIT_PORT=443
export PGSPLIT_BIND=127.0.0.1
docker compose config --quiet
docker compose up --build -d --wait --wait-timeout 120
```

Replace the example hostname with a lowercase DNS name, without scheme, path or default port. For nonstandard ports include the port in both host and port settings as in the local test. The default loopback binding keeps the service private. Set the bind address to the intended interface only after configuring firewall rules, DNS, certificate validation and access restrictions. For automatic public certificate issuance Caddy must be reachable for validation on 443. Use HTTPS directly. Retain the certificates volume across restarts. Use a dedicated host name because cookies do not isolate applications by port.

Provision each user interactively after verifying their identity. Do not put passwords in command arguments. Reset invalidates that user's stored sessions.

```sh
docker compose exec app python -m pgsplit.admin create user@example.org
docker compose exec app python -m pgsplit.admin reset user@example.org
```

The production UI uses a Secure, HttpOnly, SameSite=Strict host cookie. Sessions expire after one day. Remembering the session keeps the cookie across browser restarts up to that limit. Mutating requests require the exact configured Origin. Production rejects bearer sessions and disables web registration and interactive API documentation. The local development profile retains bearer authentication.

## Capacity and data handling

- Each account can retain 10 jobs and 100 MiB of input. A single upload is limited to 25 MiB. One job runs and two may wait. The worker checks a 15-minute deadline during parsing, copying and archiving. Long uninterrupted operations may run longer.
- The application allows 10 login attempts and 60 other mutations per source address per minute. Counters are bounded, process-local and reset on restart. Users behind one gateway share limits. Run Caddy as the direct edge.
- Terminal jobs expire after 24 hours. The cleanup task runs every five minutes and on startup. Originals remain available for retries until deletion or expiry. Input limits do not bound generated file sizes. Monitor volume and temporary storage separately.
- Encrypt host disks and backups. Restrict Docker access to operators. Never send private dumps to CI. Use an independent encrypted backup destination, set a retention period and document who can restore. A named volume on the same host cannot protect against host loss.

## Monitoring and incident response

```sh
docker compose ps
docker compose logs --tail 100 app
docker compose exec -T app python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8091/ready').read().decode())"
```

Use the internal readiness probe for storage, database, free bytes, active plus queued jobs, request totals, HTTP 5xx errors and throttling. Caddy blocks external readiness requests. The public `/health` endpoint checks liveness only. Application request logs include a correlation ID returned as `X-Request-ID`, status, method and elapsed time. Treat proxy and diagnostic logs as sensitive.

Configure your host monitor to check readiness every minute. Investigate two consecutive failures, rising error counts, jobs stuck beyond the deadline, repeated cleanup warnings or less than 1 GiB free. The application rejects new uploads below eight times the configured upload limit. External alerts and off-host backups require operator configuration.

For an incident, restrict ingress, capture sanitized request IDs and times, check disk and resource pressure and pause submissions. Reset affected accounts after identity verification. If integrity is uncertain, stop the app and preserve a private snapshot before recovery. Record impact, actions and verification. Follow the [security policy](../SECURITY.md).

## Backup and restore drill

Drain jobs first. Use a unique backup volume for this workspace and a unique snapshot name each time. Mount a fresh Docker volume at `/home/pgsplit` so Docker initializes it with permissions for the non-root user. The example creates a local copy containing sensitive material. Use encrypted storage and transfer it off-host separately.

```sh
docker compose stop app
docker compose run --rm --no-deps -v pgsplit-private-backups:/home/pgsplit app python -m pgsplit.backup snapshot /home/pgsplit/snapshot-001
docker compose start app
```

Confirm the snapshot command succeeded. Restart the app even if copying fails. Preserve both the runtime directory and checksum manifest. The tool checks SQLite integrity, completed archives and SHA-256 checksums. These checks detect corruption. Use authenticated storage to protect against malicious modification.

Restore into a **new empty volume** using the same app image. Keep the source volume intact.

```sh
image=$(docker compose images -q app)
docker run --rm -v pgsplit-private-backups:/backup:ro -v pgsplit-recovery-001:/app/var "$image" python -m pgsplit.backup restore /backup/snapshot-001
```

The restore rejects a nonempty destination and clears all sessions. Test the recovered volume on a separate isolated stack before cutover. Reconcile expired jobs, deletions and account resets since the snapshot. Confirm login, job history and ZIP checksums. Record elapsed recovery time and the snapshot age. Keep a known-good image digest with every backup. For rollback, stop new jobs and restore the previous image with its compatible volume. Avoid running two replicas on the same SQLite data.

## Release boundaries

The MVP is designed for private use. Public availability requires a license decision, a real domain and certificate rehearsal, operational ownership, tested external alerts and off-host recovery, dependency review and capacity testing with representative workloads. No cloud resources or publication workflow are required to run this profile locally.
