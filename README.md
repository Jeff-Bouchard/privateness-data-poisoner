# PrivateNESS - Attribution Resistance

PrivateNESS reduces individual distinguishability without reducing individual agency.

This is a pure client browser extension that reduces telemetry and fingerprinting inside the browser. It has no application server, hosted backend, local proxy, native host, or telemetry service. The current package targets desktop Chromium/Brave Manifest V3. In Strict mode it does not merely block every analytic event. It can also mutate browser-exposed surfaces and selected analytics payloads into deterministic, cohort-shaped noise so downstream profiling systems see a plausible population signal instead of a stable individual.

The Android target is Firefox for Android because Chrome for Android cannot install browser extensions. Android must use the same transformation engine, Benji controls, WORM validation, local proof, privacy guarantees, and user experience as desktop. It is a platform-specific package, not a reduced mobile edition. See `PLATFORM.md` for the binding client-only and parity requirements.

## NESS Suite

Open the extension and choose **NESS Suite**.

- **Suite on this computer:** Connect opens it.
- **Suite elsewhere:** paste the invite link from its Console ("From anywhere · Skywire"). Connect then opens it through Skywire in a tab.
- **Your own Skywire desk:** set it under Addresses instead of skywire.dev.

The Suite must be published on Skywire port 80 for now, because Skywire's tab browser ignores other ports. Yggdrasil and I2P are shown for information only; this page does not route traffic through them.

## Master Rule

No mocks. No placeholders. No fake verification.

If a screen or artifact displays simulated content, it must be clearly labeled DEMO. This package is the extension implementation, not a demo page. It works on browser traffic reachable from Manifest V3 page-world hooks and Declarative Net Request rules.

## Install

1. Open `brave://extensions` or `chrome://extensions`.
2. Enable Developer mode.
3. Choose Load unpacked.
4. Select this package folder.
5. Open the extension options and use Strict + Data Poisoning for active cohort shaping.

## What It Does

- Removes common tracking parameters with DNR rules and link sanitation.
- Blocks or redirects many known analytics beacons and pixels to `204.html`.
- Injects `injector.js` at `document_start` so page-world APIs can be patched before most site scripts run.
- Applies screen geometry first. Every transformed payload receives a deterministic synthetic resolution that is guaranteed not to equal any resolution observed in that original payload.
- Presents a coherent blend-in identity across Navigator fields, payload browser fields, WebGL vendor/renderer strings, User-Agent Client Hints, and wired Benji endpoint request headers. The synthetic client is the most common plausible one in the target population, never a rare or legacy one: anonymity is the size of the crowd you are inside, so a near-extinct identity would shrink the anonymity set toward one. Low-entropy client hints are set to values consistent with the advertised User-Agent rather than removed, because a Chromium client that sends no `sec-ch-ua` is rarer than one that sends the ordinary values.
- Excludes the host browser's real timezone, UTC offset, screen dimensions, and pixel ratio when selecting a synthetic profile. Language is `en-US` for every user.
- Takes the browser name and version from the browser it runs in: Brave presents Brave, and stays current when Brave updates.
- Uses synthetic IANA timezone profiles without daylight-saving transitions so timezone names and offsets cannot contradict each other seasonally.
- Presents the same ordinary CPU, memory, touch, and color-depth values for every user, because a browser that reports none is itself rare.
- Adds deterministic noise/clamps to fingerprinting surfaces: canvas, WebGL, audio, high-resolution timers, Date, Navigator, Intl, screen metrics, NetworkInformation, storage, and referrer.
- Acquires 2D canvas contexts with Chromium's frequent-readback hint before applying canvas noise, avoiding repeated-readback performance warnings while retaining supplied context attributes.
- In Strict mode, mutates selected `sendBeacon`, `fetch`, `XMLHttpRequest`, and WebSocket telemetry payloads before they leave the page.
- Wires persistent Benji controls to exact observed endpoint paths. An armed binding forces matching `sendBeacon`, `fetch`, or `XMLHttpRequest` traffic through deterministic cohort poisoning and records the observed result.
- Recursively replaces private URLs, titles, names, actor/account identifiers, contact fields, and organization fields without adding fields. Repository IDs remain IDs, repository owner/name values remain owner/name values, and boolean repository fields remain booleans.
- Shapes existing and previously unseen trust, reputation, social-credit, credit, reliability, compliance, score, and rating fields toward high standing; risk, fraud, abuse, default, and delinquency fields are shaped downward.
- Uses only synthetic country archetypes from a conservative positive allowlist: Canada, United States, United Kingdom, Australia, New Zealand, Germany, France, Japan, and Singapore.
- Persists only keyed endpoint/source tokens in local event logs. Raw request and initiator URLs are not stored.
- Keeps before/after payload comparisons in Chromium's in-memory extension session storage; they survive service-worker suspension but are not persisted to disk and expire when the extension reloads or the browser restarts.
- The extension does not send telemetry to Privateness.network.

## Benji Endpoint Controls

`Wire Benji` means save and activate a transformation rule for one exact network URL. `Benji armed` means that rule is active and waiting for a matching request. An armed Benji does not generate traffic, contact the URL by itself, inspect unrelated URLs, or widen the rule beyond the complete URL shown. Select `Benji armed` to pause it without deleting it; select `Remove` to delete it.

Benji is the precision tool for a known tracking or analytics URL that deserves custom protection beyond the normal Essential, Balanced, or Active Data Poisoning level. The interface reports how many exact URLs are armed and how many were proved during the current browser session. A URL is counted as proved only after the extension records a real `benji_modify` transformation for that armed rule.

Use `Edit wiring` on a saved Benji to replace the exact network URL it watches. Saving removes the old URL from that rule, arms the new URL, recalculates its private endpoint token, rebuilds browser network rules, and regenerates the stored WORM object without changing the Benji's poisoning choices. The separate `URL value shown inside poisoned data` field applies only to recognized URL fields within intercepted payloads.

Benji may be wired to any HTTP(S) origin and path. The URL does not have to appear in Recent activity, match a built-in detector, or have been blocked. Select `Wire any URL` or enter it directly. Query parameters and fragments are deliberately excluded from the rule so transient identifiers do not become part of persistent configuration. Compatibility bypasses remain authoritative.

The primary interface is the Fight back loop: choose a real collector or paste its URL, choose Full counterplay, Identity shuffle, or Trail diversion, then `Wire Benji`. Raw transformation categories remain available under `Tune the details`. A waiting target states which counterplay is armed. A target changes to `Counterplay delivered` only after a real `benji_modify` event, at which point `View exactly what changed` opens the exact intercepted body beside the exact body handed to the network API.

The Data transformation workshop includes a free-form wildcard counterplay for recognized brand, organization, and vendor fields. A single entry is used exactly; multiple entries form a deterministic rotation. This changes only compatible existing fields. For a response aimed at one collector instead of every compatible transformed request, use Benji's `Organization names` control.

## Collector Directory and Deletion Desk

PrivateNESS includes `collector-catalog.json`, a bundled, portable knowledge base that maps verified network domains to organizations and products. When a known URL is entered or selected from activity, the interface shows the organization, product, complete observed hostname, website, privacy policy, official request route, and the date of the bundled catalog. A user's manually entered collector name is never overwritten. An unmatched domain remains explicitly unidentified; PrivateNESS does not infer ownership from a suggestive hostname.

The Deletion desk searches the same bundled directory and distinguishes direct consumer request routes from analytics processors where the website or app operator must identify the end user and submit the deletion. It records only a user-selected case status in `chrome.storage.local`: official route opened, request sent, follow up, or complete. Opening a link marks only the route as opened. PrivateNESS does not submit requests, bypass identity verification, claim completion, or send case data to a PrivateNESS service. The complete directory can be downloaded and all local case history can be erased from the interface.

The Deletion desk can also prepare a strict cleanup packet for the separately installed PrivateNESS cleanup MCP. The user selects removal, suppression, or correction and supplies up to 25 independent references already known by the collector. The packet contains the collector ID, action, references, optional factual note, and explicit authorization for `cleanup_prepare`. It has no field describing whether a reference is natural or derived and no field linking the references to the browser user.

Every exported packet conforms to the bundled `cleanup-packet.schema.json`; the same schema ships with the cleanup MCP service.

Preparing a packet is not submission. The extension only copies or downloads reviewed JSON and never contacts the cleanup service. The separate MCP validates its own collector registry, requests exact NCH authorization through `mod_402` only when a real machine adapter exists, and requires a second explicit `SUBMIT` before delivery. Manual-only collectors return their official route without requesting payment.

Every WORM object is validated against the WORM Benji schema-v1 structure before it can be resolved into controls, wired, copied, or downloaded. Persisted WORM XML is regenerated canonically from normalized structured rules by the service worker; externally supplied XML strings are not trusted. The portable schema is included as `worm-benji.xsd`.

Use `Wire Benji` on an observed event or enter an exact HTTP(S) origin and path in the Benji endpoint controls. Each binding is stored locally. Configuration export deliberately omits exact Benji endpoint bindings so private paths do not leak into portable JSON files.

The controls and current-session event views show the complete resolved URL without shortening it. Persisted logs continue to store only keyed URL tokens. Activity rows whose private URL mapping expired with a previous browser session are omitted instead of showing a broken or guessed URL.

Arming a button changes policy for subsequent matching browser requests. It does not generate probe traffic. A button reports an observed result only after the extension receives a matching request event. Explicit blacklist rules still take precedence and block the request.

### WORM endpoint objects

Benji controls can resolve World Object MaRkup records from Emercoin NVS. Reads try the configured local Emercoin Core JSON-RPC service first. If the local node is unavailable and fallback is enabled, the same read is sent to `https://emerapi.info/graphql` using its `callwalletfunction` bridge.

Read operations permit only `name_show`, `name_filter`, and the local-wallet ownership check `name_list`. Resolved XML is parsed as a WORM document and only `<node type="benji-endpoint" name="..." url="..."/>` entries with HTTP(S) URLs are accepted. Listing or resolving never wires an endpoint automatically. Inspect the record and select Wire for each endpoint you want to activate. Expired NVS records cannot be wired.

Wire Benji creates and stores a canonical WORM object from the exact URL and selected custom poisoning policy:

```xml
<worm version="1">
  <hub type="privateness-benji" name="Benji endpoint controls" tags="deterministic-events,data-poisoning">
    <node type="benji-endpoint" name="Endpoint name" url="https://endpoint.example/path" tags="deterministic-events,data-poisoning">
      <poisoning screen-geometry="true" browser-identity="true" direct-identifiers="true" private-urls="true" geography="true" organizations="true" reputation="true" replacement-url="https://www.wikipedia.org/" organization-names="Nortel,BlackBerry"/>
    </node>
  </hub>
</worm>
```

Each armed Benji has a `Publish WORM` action. It opens the local-Core publishing form with the armed object, a complete `worm:privateness-benji:` NVS name, and 365 days pre-filled. For `name_new` this is the initial lease; for `name_update` it is time added to the existing lease. Preparing the write validates the canonical schema-v1 XML, enforces Emercoin's name and value sizes, checks whether the name is new, and permits an update only when `name_list` proves that the configured wallet owns the active name.

Publishing never happens during wiring or preparation. The user sees the exact `name_new` or `name_update` operation, NVS name, XML byte count, lease, and SHA-256 digest, then must type `PUBLISH`. The frozen authorization expires after two minutes. Immediately before writing, the service worker regenerates and compares the WORM and rechecks name state and ownership. Only the configured local Emercoin Core may receive `name_new` or `name_update`; the public EmerAPI fallback has no write path.

An on-chain WORM is public. Its NVS name, exact endpoint URL, and complete poisoning policy become blockchain data, and the local wallet pays the applicable NVS transaction fee. PrivateNESS reports that local Core accepted the transaction and does not pretend that network confirmation is immediate.

The RPC password is stored under a separate extension-local key. It is never returned by configuration messages and is never included in configuration exports. When public fallback is used, the requested NVS record name or listing prefix is disclosed to `emerapi.info`; endpoint bindings and browser traffic are not sent there.

Each `<poisoning>` switch controls only matching values already present in the payload. No policy, engine, WORM, or debugging fields are added to transmitted bodies. The replacement URL and organization names are used only when their corresponding categories are enabled.

## Before / After Inspection

For a modified event, select `before / after` in the Events table. The left side is the body intercepted from the page. The right side is the body handed to the browser network API after sanitization and cohort shaping.

Comparisons are intentionally held only in extension session memory because the before body may contain private identifiers. Persisted logs contain only keyed endpoint and source tokens. The inspector proves the local transformation, not receipt or acceptance by the remote endpoint.

## Attribution Resistance Model

The poisoning seed is partitioned as:

```text
KEY::topLevelSite::trackerOrigin
```

That means each tracker sees a coherent synthetic cohort identity for a given top-level site, while different trackers and different first-party contexts see different shaped identities. The goal is to reduce linkability and make the individual signal too unreliable for behavioral profiling.

Strict-mode payload rewriting is schema-preserving:

- Only existing keys are eligible for replacement.
- No objective, engine, partition, cohort, marker, activity, funnel, or debugging fields are transmitted.
- Duplicate form keys and their order are preserved.
- Opaque and unrecognized values remain unchanged.
- If no recognized value changes, the original body is handed to the network API byte-for-byte.
- Before/after evidence exists only in local extension session memory and is never attached to the request.

## Browser Boundary

This extension can affect browser-visible traffic that passes through web APIs it can patch or DNR rules it can apply. It is not Wireshark, Npcap, a VPN, a kernel filter, or a system-wide proxy.

PrivateNESS deliberately stays inside that boundary. A native capture layer, companion daemon, proxy, VPN, TUN/WFP component, relay, or web service is not part of the product architecture. Development tests may use a temporary local page server to exercise browser requests, but no such server is packaged, started, or required at runtime.

## Files

- `manifest.json`: MV3 config and permissions.
- `service_worker.js`: config storage, stats/logs, DNR match listener, message handling.
- `rules_analytics.json`: DNR removeParams, block, and redirect rules.
- `content.js`: injects page-world code and relays poisoning events.
- `injector.js`: fingerprint surface shaping and strict-mode payload poisoning.
- `options.html`, `options.js`: options UI, local counters, logs, export/import.
- `live.html`, `live.js`: live local event stream.
- `logging.js`: local reproducibility log support.
- `204.html`: empty safe redirect target.
- `PRIVACY.md`, `privacy.html`: zero-collection privacy policy.
- `PLATFORM.md`: binding client-only architecture and Android parity contract.
- `collector-catalog.json`: bundled collector ownership and privacy-route knowledge base.

## Limits

- Sites may detect monkey-patched APIs.
- The extension makes selected page-world APIs, payload fields, and wired endpoint request headers report IE11; it does not replace Chromium's rendering engine or make every browser behavior identical to IE11.
- MV3 cannot alter Chromium's TLS handshake, HTTP/2 behavior, IP address, or every browser implementation detail. A native proxy/TUN/WFP layer is required to change those network fingerprints.
- MV3 limits request-body manipulation; page-world hooks cover web APIs, while DNR covers URL/header-level behavior.
- Whitelisted origins bypass suppression and poisoning.
- Some high-traffic services are not hard-redirected for compatibility; Strict mode still applies page-world shaping where possible.

## Development

Edit files, then reload the unpacked extension from `brave://extensions` or `chrome://extensions`. Use the options page and live log to inspect real local events.
