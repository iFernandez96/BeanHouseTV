# Public-source boundary

This directory is a sanitized source export of the canonical 0.7.0 TV app.
The export preserves playback, UHD photo handoff and cancellation, source
catalog routing, thumbnails, filtering and sorting, controller telemetry,
structured logging, and host tests.

Excluded from the public tree:

- embedded connection credentials and endpoint defaults;
- signing keys, certificate stores, private signing fingerprints, and signed
  WGT files;
- device addresses, hardware identifiers, logs, sessions, process details,
  backups, rollback packages, and physical-test captures;
- generated image workspaces, storyboards, duplicated source artwork, build
  stages, and compiled Python cache files.

The sender URL and connection key are entered in Settings and stored only in
the TV application's local storage. The key field is masked and never echoes a
saved value. A clean install performs no sender request until both values are
configured.

Documentation uses reserved example domains and RFC 5737 documentation
addresses. They are inert examples and not deployable defaults.
