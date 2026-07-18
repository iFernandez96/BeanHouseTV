# BeanHouse structured logging

Date: 2026-07-15  
Applies to: House Courier browser UI and local Node sender service

## Canonical event envelope

Every event produced by the browser or server has the same primary fields:

| Field | Meaning |
|---|---|
| `timestamp` | ISO-8601 UTC event time. |
| `severity` | `DEBUG`, `INFO`, `WARN`, `ERROR`, or `FATAL`. |
| `component` | Bounded subsystem name such as `source`, `http`, `transfer`, or `browser`. |
| `route` | URL path or logical server component; query, fragment, user information, and credentials are removed. |
| `operation` | Bounded action name. |
| `event` | Stable machine-readable state-transition/result name. |
| `request_id` | Bounded request identifier propagated in `X-Beam-Request-ID` where an HTTP boundary exists. |
| `correlation_id` | Deterministic 16-character pseudonymous reference for transfer/connection/preparation correlation. Raw bearer-like identifiers are never retained. |
| `details` | Sanitized, bounded event context. |
| `error` | Sanitized `{type,message,stack,code}` error context when applicable. |

Browser events retain compatibility/triage fields (`event_id`, `session_id`, `device_id`, `app_version`, monotonic time, visibility, online state). Server events retain the former `time`, `level`, `requestId`, and flattened detail aliases so existing diagnostics readers continue to work. Sanitized legacy details are written first and canonical fields last, so no compatibility field can overwrite the canonical schema. The canonical fields are authoritative for new tooling.

## Correlation

Browser source calls, diagnostics uploads, and diagnostics exports send `X-Beam-Request-ID`; the server echoes it in the response and records it as `request_id`. Source and export start/terminal events retain that same ID; upload-attempt evidence is included in the batch it describes. Browser API events record the query-free API path rather than the page path. Transfer IDs, connection IDs, room references, operation tokens, preparation IDs, device IDs, session IDs, and batch IDs are converted to deterministic pseudonymous references before server-side persistence. Already-pseudonymized transfer/room references are not hashed a second time, so canonical and legacy correlation fields remain joinable.

## Safety and bounds

The shared implementation is [`public/structured-log.js`](../public/structured-log.js). It is loaded directly in the browser and required by Node, preventing schema drift.

- Authorization/cookie/token/password/secret/credential/API-key fields are replaced with `[REDACTED]`.
- URL query strings, fragments, embedded usernames, and passwords are removed.
- common email/username/phone/device/source labels become `[REDACTED_USER]`; filesystem/backup/quarantine-path fields become `[REDACTED_PATH]`. Video filenames become `[REDACTED_FILE]` while retaining a normalized extension useful for media triage.
- bearer values, query secrets, credential-like text, and home-directory usernames are scrubbed from messages and stacks.
- objects are bounded to 5 levels and 60 keys; arrays to 50 values; strings to 2,000 characters. Cycles and deeper values use explicit markers.
- exact duplicate events are suppressed briefly and each component/event pair is rate-limited. Dedup/rate state is capped (browser 256 entries, server 512), suppression totals are observable in logger statistics, and the upload scheduler proves pending work exists before recording an upload attempt. The telemetry transport therefore cannot create a self-sustaining upload loop after its cursor catches up.

Do not place video contents, credentials, auth headers, raw transfer tokens, or personal data in event names. Put operational context in `details` so the sanitizer can apply key-aware rules.

## Capture and retention

The browser captures synchronous `error` and asynchronous `unhandledrejection` events through the shared installer. Node observes fatal exceptions and fatal unhandled rejections through `uncaughtExceptionMonitor`, including the supplied origin. Capture never prevents the platform's normal error semantics or changes the fatal exit status.

Browser events are retained in local storage as the newest 1,000 entries and uploaded in bounded batches. Server and collected browser events are written as newline-delimited JSON under `diagnostics/`; the current file rotates to one `.previous` file at the configured size limit (16 MiB by default). Export combines the server snapshot with any pending browser events and falls back to a browser-only export on a bounded server/body timeout.

The collector requires an object batch with an `events` array, salvages only object siblings with a nonempty event discriminator, and records submitted/accepted/rejected counts. Accepted siblings are sanitized and appended as one commit-aware block. A filesystem or rotation failure returns HTTP 507 rather than acknowledging the batch, so the browser retains its cursor and retries instead of discarding the last copy.

## Triage recipe

1. Start with the latest `ERROR` or `WARN` event and note its `request_id` and `correlation_id`.
2. Search the NDJSON export for the same identifier to join browser request start/result to the server operation and transfer state changes.
3. Follow `component`, `operation`, and `event` chronologically. Use `details.status`, `duration_ms`, state transitions, and bounded error context to locate the first failure rather than later symptoms.
4. Check diagnostic health in the UI for queued/dropped events or persistence/upload degradation. A browser-only fallback export remains useful when the server collector is unavailable.

Example (values illustrative):

```json
{"timestamp":"2026-07-15T15:30:00.000Z","severity":"INFO","component":"source","route":"/api/source-roots","operation":"list","event":"request_completed","request_id":"c15f...","details":{"method":"GET","status":200,"duration_ms":18}}
```

## Verification

`test/structured-log.test.js` covers the schema, severity normalization, raw/pre-sanitized correlation, credential/query/path/user/file redaction, error scrubbing, recursion/size/cycle bounds, bounded duplicate/rate suppression counters, browser unhandled hooks, Node monitor origins, and unchanged fatal exit behavior. Batch-policy coverage prevents a caught-up cursor from starting telemetry work. Integration checks canonical server/request/transfer fields, malformed-sibling salvage, top-level batch rejection, and non-acknowledgment on collector write failure while preserving sanitized legacy aliases. The real Chromium harness checks canonical browser storage, source/upload/export routes and request IDs, finite upload-attempt volume, filename redaction, sanitized error/rejection capture, diagnostics failure/recovery, and export fallback.
