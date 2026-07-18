# Android structured logging contract

House Courier writes one JSON object per line through `LogStore`. All callers,
including legacy `i`, `w`, and `e` calls, pass through the same envelope,
privacy policy, size bounds, deduplication gate, durable queue, and upload path.

## Envelope

Every new event contains:

- `event_id`, ISO-8601 `timestamp` (`time` remains for compatibility), and
  monotonic time;
- `severity` (`level` remains for compatibility), `component`, `event`, and
  `operation`;
- app version/code, pseudonymous session/device identity, and bounded device
  and thread descriptions;
- when available, `request_id`, `correlation_id`, pseudonymous `transfer_id`
  and `job_id`, plus sanitized `route` and `endpoint`;
- bounded `message`, structured `details`, `error_type`, `error`, and stack.

Transfer/job values passed through the existing operation parameter are never
written verbatim. They become a stable `id-` SHA-256 prefix so related events
remain searchable without disclosing the protocol token. HTTP and preparation
API work uses nestable thread-local scopes; each scope restores or removes the
previous context in `close()`.

## Instrumented boundaries

- Activity create/resume/pause, key picker/name/route/folder interactions,
  binding, intake results, and error paths.
- Service creation/destruction, signaling state, queue mutations and analysis,
  transfer/preflight/hash/preparation transitions, persistence failures,
  source lifecycle, and provider health.
- Phone HTTP request accepted/classified/finished boundaries with request ID,
  route kind, method, duration, and resource-settlement context.
- Preparation API request, endpoint attempt, success/failure, and final
  settlement with sanitized route/endpoint and transfer correlation.
- Uncaught process exceptions. The installed handler is guarded against its
  own failure, requests a best-effort flush, and always delegates to the prior
  default handler when one exists.

## Privacy and bounding

`StructuredLogPolicy` centrally removes bearer values, authorization/cookie
and credential assignments, secret query values, provider/file/storage URIs,
raw network hosts, and full network URLs from free text. This includes quoted
JSON-style secrets, encoded provider URIs, private app-storage paths, scalar or
list-valued signal targets, and otherwise unlabeled IPv4 values. Endpoint
fields, including scheme-less host/port values, keep topology only through a
stable host hash; route fields exclude query strings.
Structured keys associated with IDs, credentials, endpoints, hosts, routes,
or paths receive field-specific pseudonymization/sanitization. Messages,
details, errors, and stacks are bounded.

The same recursive policy is applied when older queued JSON is read for
upload. Its original `event_id` is retained separately only for local removal;
the outbound object is sanitized. Existing valid or malformed local log lines
are also sanitized at export, so upgrading does not expose older URI/endpoint
text through the support-document workflow.

## Volume and failure behavior

Identical severity/component/event/correlation/message/error signatures within
five seconds are coalesced. The LRU-style dedup table is capped at 256 keys; the
signature also includes sanitized error text and structured details so distinct
failures are not discarded. The next emitted event reports
`deduplicated_count`. Local files, upload queue, event count, upload batch
count, and upload bytes retain their existing hard limits. Diagnostic uploader
health uses the same nested `details` schema and dedup gate, emits unhealthy
states at warning severity, remains local/nonrecursive, and keeps the separate
upload-failure rate limit.

Logging is observational: it does not change transfer, queue, source, URI,
notification, retry, or teardown decisions. Logging failures are contained,
and contextual scopes close in `finally` blocks.

## Offline verification

`StructuredLogPolicyTest` exercises correlation, quoted/encoded/target/IP
redaction, endpoint/route sanitization, bounds, dedup suppression/recovery, and
table capacity.
`StructuredLoggingSourceTest` verifies the envelope, context settlement,
uncaught-handler delegation, instrumentation boundaries, legacy sanitization,
and bounded/nonrecursive storage. `Cycle6Loop2RobustnessSourceTest` covers the
adjacent lifecycle, persistence, stale-callback, catalog-cancellation, and URI
ownership requirements. `Cycle6Loop3DiscrepancySourceTest` verifies immutable
preparation correlation, health schema/dedup severity, periodic source-query
cancellation, stream-notification teardown, and the final privacy rules.
