# Contributing to PGSplit

The open-source license is pending. Please discuss contributions with the maintainer before submitting code.

Start from the latest main branch. Keep changes scoped to one problem, add a regression test for bugs and document behavior changes. Follow the [development steps](README.md#development) for Python and frontend setup. Run pytest and the production UI build. For user-facing changes run the Chromium suite. For parser or restore changes also run the PostgreSQL restore check.

Describe the user impact, verification, compatibility and rollback in your pull request. Use synthetic SQL fixtures only. Follow the [security policy](SECURITY.md) for sensitive reports.
