# Mongoose 9 migration

Use Node.js 24 and MongoDB 4.4 or newer. The bundled driver requires wire protocol 9 or newer. Test against a supported server before rollout. Do not point integration tests at an existing database.

Install with `npm ci` and run `npm test` with a local MongoDB server executable on PATH or provide its path via `MONGOD_BIN`. The tests start their own temporary mongod on a random loopback port, replace app configuration before loading Express and discard only the temporary data directory. Verified with MongoDB 7.0.26 on Linux.

The identifier plugin preserves the identitycounters collection, the unique field/model index and the latest count per sequence. No migration script runs on install. Before using existing data, verify that each populated model has a single counter for field id whose count is at least the maximum issued numeric id. Verify the database version and backup procedures separately. Roll back source, manifest and lock together. Never reset counters on rollback.

Live OAuth, real credentials, SRV DNS and external services are not exercised. This change addresses the critical driver advisory. Other findings in the older HTTP stack remain.
