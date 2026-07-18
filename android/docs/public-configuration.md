# Public Android configuration

The public Android source contains no computer address, TV address, hardware address, device ID,
or preparation credential. A fresh install is intentionally offline until its owner configures it.

Open **Settings → Phone & computer** and provide:

1. **TV target** — the TV hostname or IP address. The optional MAC field enables Wake-on-LAN.
2. **Computer routes** — one to four sender hostnames or IP addresses, tried in order.
3. **Preparation credential** — the credential configured on the sender. It is masked in the UI,
   stored in Android private `SharedPreferences`, excluded from diagnostics, and never committed.

Missing or invalid configuration fails closed: the TV controller is not created, signaling is not
started, server discovery is disabled without its health-check credential, and preparation requests
are rejected before network access. Clearing the TV target or preparation credential immediately
returns the affected feature to that disabled state.

For tests and documentation, use RFC 5737 hosts such as `192.0.2.10` or the reserved domain
`computer.example.invalid`. Never put real deployment values in source, fixtures, or bug reports.
