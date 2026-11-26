# Product Improvement Plan

## Product Assessment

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

## Next Priorities

1. Add explicit job cancellation to the backend state machine and worker runner before exposing cancellation in the UI.
2. Persist audit reports at job completion rather than rebuilding them on each completed-job open; this matters for very large dumps.
3. Add UI/browser integration tests for upload progress, job switching, health navigation, restore preview, and permission errors.
4. Provide signed, expiring artifact downloads and an object-storage abstraction before multi-user remote deployment.
5. Move parsing to a durable worker queue with cancellation, retries, event streaming, and per-job resource limits for enterprise-scale dumps.
