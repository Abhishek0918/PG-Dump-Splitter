# Publishing a stable release

Ordinary branch pushes do not publish images or create releases.

## Before tagging

1. Review redistribution rights and commit the approved license in `LICENSE`. The release guard verifies the Apache 2.0 text against its SHA-256 digest.
2. Protect `main` and restrict creation, update and deletion of `v*` tags to release maintainers. Restrict the GitHub `release` environment to these tags. Add reviewer approval where available. Ensure Actions can publish packages for this repository.
3. Update the version in `pyproject.toml` and reconcile other version displays. Merge the reviewed changes and wait for the **CI** push run on `main` to pass. Test from a clean checkout using `python -m pytest -q`.
4. Tag that exact commit using a new stable version matching the package. For example, if the approved version is 2.2.0 and this tag is unused, run the following from a clean checkout.

```sh
git fetch origin main --tags
git tag -a v2.2.0 origin/main -m "PG Dump Splitter 2.2.0"
git push origin refs/tags/v2.2.0
```

The release workflow builds one Linux amd64 image, runs the synthetic upload and ZIP smoke test inside it, then pushes that same image to GHCR with the version (without the leading `v`) and `latest`. GitHub Releases receives generated notes, a digest-pinned `compose.release.yaml` and `SHA256SUMS`. The workflow uses the job token and needs no personal token.

## Verify distribution

For the first public release, review the GHCR package visibility and enable public access after approval. Test anonymous image access on a clean machine without registry credentials. Download all named release assets (excluding automatic source archives) from the same [release](https://github.com/Abhishek0918/PG-Dump-Splitter/releases) into a dedicated directory. In a POSIX shell with Docker Compose and sha256sum installed, run

```sh
sha256sum -c SHA256SUMS
docker load -i pgsplit-linux-amd64.tar.gz
docker compose -f compose.release.yaml pull
docker compose -f compose.release.yaml up -d --wait
```

Open <http://127.0.0.1:8091> and verify a synthetic dump locally. This profile permits registration and is intended for loopback use. Stop it with `docker compose -f compose.release.yaml down`. Keep the directory and named volume for the next start. See [private deployment](operations.md) for the separate HTTPS profile.

## Recovery

Registry pushes and GitHub release creation are separate operations. If one fails, inspect the published digest, GitHub Releases and `latest` before retrying. If an image escaped prematurely, restore the previous verified digest as `latest`, communicate the affected version and use a new patch version for the correction. Never move a published Git tag. Users can return to the previous release's Compose file and its compatible backed-up data. Preserve the current volume during rollback.
