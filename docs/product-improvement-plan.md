# Product Improvement Plan

## Release goal

Ship PGSplit as a free, self-hosted PostgreSQL tool. A visitor can learn about it on GitHub Pages, download a verified release and split a dump on their own computer. GitHub receives the source and build artifacts. Database files, accounts and analysis results stay on the user's host. No hosted database, paid server or custom domain is required.

This plan supersedes the hosted launch proposal and enterprise roadmap for the MVP. The zero hosting budget assumes a public repository, standard public GitHub Actions runners and public packages. Users supply Docker, disk space and compute.

| Phase | Deliverable | Acceptance |
| --- | --- | --- |
| 1 | Local Docker workspace | Build, upload, persist jobs and restore the test database |
| 2 | Analysis workspace | Inspect objects, dependencies and health, preview restore scripts and export results |
| 3 | Private production profile | Verify HTTPS, closed registration, isolation, quotas, cleanup and offline recovery |
| 4 | GitHub distribution | Publish a static product site, versioned image and checksummed release with a one-command local start |
| 5 | Optional scale work | Reassess queues, shared storage and managed hosting after user feedback |

## Phase 4 launch checklist

1. Test the packaged app locally against synthetic fixtures. Check larger private dumps on loopback only. Never include those dumps, their outputs or screenshots in CI.
2. Review contributors' rights, dependencies and redistribution terms. Apache-2.0 is approved for PGSplit. Check the packaged inventory against [third-party terms](../THIRD_PARTY.md) before tagging.
3. Merge the deployment branch through review. Require passing main CI. Enable GitHub Pages with the Actions source and run the Pages workflow. Verify project-relative links and mobile layout.
4. Follow the [release procedure](release.md) for a tag matching the package version. Publish the tested image to GHCR and attach digest-pinned Compose configuration and checksums to GitHub Releases.
5. Verify anonymous pulls, checksum verification, registration, upload, search, download, restart and deletion on a clean host. Confirm the previous release can be restored with its matching backup. Announce only after these checks pass.

Keep the [private HTTPS profile](operations.md) available for trusted teams. Public uploads, hosted accounts, a browser-only parser and AWS infrastructure are outside this release.

## Earlier product assessment

PGSplit is strongest after a dump completes: it has object search, an ERD, dependency analysis, restore assets, schema comparison, and a health-audit engine. The primary product risk was discoverability: health findings were available through the API but not through the user interface, leaving users to infer restore risk from isolated warning counts.

This delivery closes the highest-value workflow gap:

```text
Upload or path -> split and inspect -> review health risks -> preview restore -> download artifacts
```

It also removes command-palette actions that navigated to nonexistent routes or could delete a job while labelled as cancellation.

## Delivered

- Added a Schema Health tab with score, grade, severity groups, impacted objects, and remediation commands.
- Loaded audit data together with completed-job artifacts.
- Protected against stale explorer, graph, restore, and audit data while users switch jobs quickly.
- Replaced invalid command-palette routes with real product navigation.
- Added ownership-focused audit API tests.

## Post-MVP backlog

1. Add explicit job cancellation to the backend state machine and worker runner before exposing cancellation in the UI.
2. Persist audit reports at job completion rather than rebuilding them on each completed-job open; this matters for very large dumps.
3. Add UI/browser integration tests for upload progress, job switching, health navigation, restore preview, and permission errors.
4. Provide signed, expiring artifact downloads and an object-storage abstraction before multi-user remote deployment.
5. Move parsing to a durable worker queue with cancellation, retries, event streaming, and per-job resource limits for enterprise-scale dumps.
