# Direct transfer resume and integrity

BeanHouse TV direct transfers use a backward-compatible protocol v2 over the existing WebRTC data channel. The sender assigns a stable transfer ID and a metadata fingerprint based on name, size, modification time, and MIME type. The TV replies with the last durable byte offset, and the sender reads and hashes the prefix locally before continuing at that offset.

The receiver writes to a hidden `.part` file and persists a checkpoint after every 1 MiB flush. A clean disconnect also flushes and checkpoints. After an abrupt app or TV failure, up to the unflushed chunk may be retransmitted. If the partial file size and checkpoint disagree, the partial is discarded and the UI asks the user to restart.

The sender supplies a final SHA-256 digest. The TV rereads the partial incrementally from storage, without loading the whole video into memory, and exposes it in the library only after the digest matches and the file is renamed. A mismatch deletes the partial. Cancel also deletes the partial. New transfers reserve 64 MiB of free internal storage and check only the remaining bytes when resuming.

Partial checkpoints expire after 24 hours. Completion receipts expire after seven days and make a repeated final message idempotent. Protocol-v1 senders remain supported, but their transfers restart after interruption and use their original integrity behavior.

## Platform and browser limitations

Resuming an existing Tizen file requires Filesystem API 5.0: `openFile(path, "rw")`, `FileHandle.seek(offset, "BEGIN")`, and `writeData`. The widget therefore declares Tizen 5.0 as its minimum required version. If the runtime lacks seek support, the receiver rejects resume explicitly instead of corrupting the partial.

Browsers do not allow a page to silently regain a previously selected local `File` after reload. House Courier preserves the transfer ID and fingerprint for seven days, but the user must reselect the same file. Final SHA-256 validation catches a different file with coincidentally identical metadata; on mismatch, the next retry starts cleanly.
