# BeanHouse TV structured logging conventions

Date: 2026-07-15  
Scope: packaged TV frontend and every event emitted through `logEvent` or
`playbackLog`. Logging must never change control flow, playback, transfer,
storage or network behavior.

## Event envelope

Every newly emitted event uses schema version 1 and contains:

- `timestamp`: ISO-8601 wall-clock time; `mono_ms` supports local sequencing.
- `severity`: `DEBUG`, `INFO`, `WARN` or `ERROR`.
- `correlation_id`, `request_id`, `attempt_id`: bounded identifiers used to
  connect frontend, request, preparation, transfer and playback stages.
- `component`: owning subsystem such as `ui`, `source`, `transfer`, `player`,
  `storage`, `device`, `signal` or `app`.
- `route`: active TV route when the event was created.
- `operation`: stable machine-readable event name.
- `details`: sanitized, bounded structured context.
- `error`: sanitized `{name,message,stack,code}` or `null`.
- session, device, application version and brand metadata.

`time`, `level`, `event` and `context` are compatibility aliases added only to
the upload payload (`uploadEnvelope`); stored envelopes are lean and omit them.
Persisted legacy events are re-enveloped and sanitized by a deferred startup
migration (after first paint) before the schema marker is advanced.

## Redaction and bounds

The shared boundary redacts values whose keys identify authorization, cookies,
credentials, passwords/passcodes, secrets, tokens/API keys, email, usernames or
phone data. It also removes Bearer/Basic values and credential-like query or
inline assignments from arbitrary strings, URLs, error messages and stacks.
Raw request headers and credentials must never be logged by callers.

Strings are capped at 512 characters and stacks at 1,600. Details are capped at
four levels, 40 keys per object and 20 array entries. Cycles become
`[CIRCULAR]`; excess depth/items/keys become explicit truncation markers. File
sizes, durations, codec facts, status names and opaque operation IDs remain
available for triage, while credential-bearing and direct personal identifiers
do not.

## Correlation

Callers should provide an existing stable identifier in context rather than
inventing a second one. Priority is explicit correlation, request, playback,
transfer, preparation job, source, then session. `playbackLog` injects the
current playback ID automatically. Request generations, transfer IDs and job
IDs already present in existing call sites are promoted into the envelope.

An operation spanning stages should keep one correlation ID while using
`request_id` or `attempt_id` for a particular retry. A new playback title or
replacement request must receive a new attempt ID so stale callbacks cannot be
misattributed.

## Deduplication and rate limiting

The queue remains capped at 2,000 events and diagnostic uploads remain bounded
to 200 events. Identical `WARN`/`ERROR` envelopes with the same component,
operation, correlation, details and error inside two seconds are suppressed;
the Settings health panel exposes the cumulative suppression count. The dedup
index is capped and aged after 60 seconds.

Generic remote/button activation supplies coverage for frontend interactions
without logging user-entered text or arbitrary dataset values. Repeated
identical activation inside 300 ms is suppressed, its index is capped/aged, and
domain-specific transfer/playback/source events remain the authoritative
outcome logs. Existing buffering progress and playback warning throttles remain
in place.

## Global failures

`window.onerror` and `unhandledrejection` both call the same `logEvent` root.
They retain an Error object when one exists, then the normal sanitizer handles
message, source, stack and nested reason data. The console receives only the
sanitized envelope error/details, never the original unsanitized payload.
The only direct-console fallback is a diagnostics/local-storage write failure,
where calling `logEvent` would recurse; it emits only the internal storage key
and error class, never the failed value, message or stack.

## Operational coverage

Existing TV events cover UI activation and route context; source/device/API
request start, result, timeout and failure; preparation lifecycle; system and
direct transfer admission/progress/terminal state; playback request, prepare,
buffer, seek, tracks, recovery and completion; storage scans/mutations; signal,
peer and application lifecycle. New events should extend those roots rather
than write directly to local storage, the collector or console.
