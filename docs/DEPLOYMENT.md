# Owner-authorized deployment boundary

Public verification and physical deployment are separate trust domains.

The public repository can verify source, tests, reproducible local build hashes, and a deterministic deployment plan. The included orchestrator is deliberately a plan/hash/authorization verifier, not a device executor: it contains no process launcher or device command. Physical deployment additionally requires an owner-held execution adapter and inputs outside the repository:

1. Exact-hash rollback packages for every component that may change.
2. A private rollback manifest and deployment adapter.
3. Device endpoints supplied at runtime, never committed.
4. A private mode-0600 authorization file bound to the public manifest hash and expiring within 15 minutes.
5. Explicit PASS evidence for every physical checklist item.

Missing or mismatched private inputs must stop before any device/runtime command. After mutation, a failure must capture evidence, restore changed components in reverse order, and verify every baseline. The TV remains completely off limits during public build and test workflows.
