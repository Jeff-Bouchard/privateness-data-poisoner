# Privateness — Privacy Policy (Zero Collection)

Effective date: 2025-09-01

Privateness is “the quality of being private.” This browser extension protects users by reducing tracking and fingerprinting inside the browser. We operate with a strict zero‑collection promise.

## 1) What the extension does

- Reduces tracking and fingerprinting (e.g., suppresses analytics beacons, adds small noise to fingerprinting APIs, clamps timing precision).
- In Strict + Data Poisoning mode, the extension may modify outbound analytics/telemetry requests so that third-party endpoints receive synthetic payloads.
- All protections run locally on the user’s device.

## 2) Zero data collection

- We do not collect, receive, transmit, sell, rent, or share any personal or non‑personal user data.
- The extension does not send telemetry or analytics to Privateness.network or any other party on our behalf.
- We have no server‑side components for this extension’s operation.

Clarification:

- The extension does not transmit any data to Privateness.network.
- The extension may suppress or modify requests that your browser would otherwise send to known third-party analytics endpoints. When enabled, data poisoning sanitizes identifying fields before adding synthetic cohort values.
- When the user explicitly resolves or lists a WORM record and the configured local Emercoin Core service is unavailable, the optional public fallback sends only the requested NVS name or listing prefix to `emerapi.info`. It does not send endpoint bindings, RPC credentials, page content, or browser traffic.
- When the user explicitly prepares, types `PUBLISH`, and submits a WORM, the extension sends the chosen NVS name and complete schema-verified XML to the user's configured local Emercoin Core. That XML contains the exact endpoint URL and poisoning policy. Core may broadcast the transaction, making the NVS name and XML public blockchain data. EmerAPI is never used for writes.
- While the NESS Suite page is open, the extension asks the configured Suite address (by default this computer) for its status. Connect opens the Suite in a tab. Opening it through Skywire loads the configured Skywire page (by default skywire.dev, operated by Skycoin); the node address and any invite code follow `#` in the link and are not sent to that site.

## 3) Local‑only operation

- Any operational state is stored locally in the browser (e.g., settings). We do not receive it.
- Optional diagnostic logs (when explicitly enabled by the user via Audit/Diagnostic mode) remain on device and never leave it.
- Persisted event logs use keyed endpoint/source tokens instead of raw request or initiator URLs.
- Before/after payload comparisons remain only in Chromium's in-memory extension session storage and expire when the extension reloads or the browser restarts. The intercepted before body may contain private values because it shows what the page attempted to send.
- Legacy raw-URL log entries are converted to keyed tokens when the updated service worker starts.
- The Emercoin RPC password is stored under a separate extension-local key and is excluded from configuration responses and exports.
- Prepared WORM publication plans are kept only in extension session memory, expire after two minutes, and are consumed before a write is attempted.
- Deletion desk case progress is stored only in extension-local storage. It contains a collector record ID, a user-selected status, and the local update time; no identity document, request content, or personal identifier is collected. The user can erase all case history from the Deletion desk.
- A cleanup packet is created only after the user selects a collector, supplies independent collector-side references, and chooses copy or download. The extension does not transmit that packet. It contains no browser identity, PrivateNESS account, or reference-to-user linkage unless the user deliberately writes such information into the optional factual note.

## 4) Instant ON/OFF and deletion

- A global ON/OFF control (Benji) is available in Options. Green = ON, Red = OFF. Turning OFF disables protections immediately.
- A Reset control deletes all locally stored diagnostic traces and counters immediately.

## 5) Audit/Diagnostic mode (optional)

- When ON, the extension may observe and log matching events locally to help troubleshoot breakage.
- By default, Audit/Diagnostic mode is OFF. When OFF, no diagnostic logs are recorded.

## 6) Permissions and scope

- Requests the minimum permissions necessary to reduce tracking within pages you visit.
- Does not access or transmit page content or identities to us.

## 7) Children’s privacy

- Not directed to children. No data is collected.

## 8) Security

- Minimized permissions, validated inputs, local‑only processing.
- RCE-resistance: no dynamic code execution (no `eval`, no `new Function`, no string-based timers).
- DOM safety: user-controlled data is written with `textContent` (no `innerHTML` for untrusted data).
- Content Security Policy (extension pages): `script-src 'self'; object-src 'self'; base-uri 'none'; frame-ancestors 'none'`.

## 9) Contact

- [privacy@privateness.network](mailto:privacy@privateness.network)

## Links

- Bitcointalk announcement: <https://bitcointalk.org/index.php?topic=5272741.0>

---

Publisher Certification: We certify that this extension collects no personal or non‑personal data. All operation is on‑device. Users can disable protections instantly and delete local traces at any time.
