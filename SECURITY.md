# Security and data handling

Report security issues privately through GitHub private vulnerability reporting if enabled, or contact the repository owner privately. Do not post customer dumps, credentials, personal data or session cookies in issues. Include the commit, deployment mode, expected behavior and a minimal synthetic reproduction.

The supported pilot runs on a dedicated host for trusted users. Use the production Compose file for shared access. Keep the default local configuration on loopback. A database dump, every extracted file, SQL preview, report and backup may contain confidential information. The application analyzes SQL without connecting to the source. Restore scripts execute SQL with the permissions of the person running them. Review them and use a disposable target first.

The operator controls the host, encrypted storage, certificate keys, backups, account provisioning and network exposure. Use synthetic records in tests. Read the [operations guide](docs/operations.md) for retention, recovery and incident response.
