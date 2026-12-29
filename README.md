# PrivateNESS 0.23.3

Protection runs before a page's own code, in every frame. Your settings never enter the page: `page.js`, in the page, asks `content.js`, on the extension's side, what to do with one request at a time and receives only that answer. The scripting permission is used to register `page.js` with the browser.

Logging is off by default. Turn it on only when you want to review new events. Diagnostics also enables logging and suspends request blocking and transformation. Use Clear logs to remove recorded events. Pages that were already open when PrivateNESS was installed or resumed need a reload.

Backups include site lists and browser choices. They exclude saved Benji rules, wallet and Suite connections, and logging choices. Importing preserves those settings on the receiving device.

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
5. Pin PrivateNESS and open its icon. Use a separate browser profile for this candidate. Avoid running two copies at once.

## What It Does

- Removes common tracking parameters with DNR rules and link sanitation.
- Blocks many known analytics beacons and pixels.
- Protects a page from its first line, including blank, generated and third-party frames, workers, shared workers and worklets. What cannot be covered is not started: service workers, and workers on sites that forbid prepared ones. Requests with a body (`fetch`, `XMLHttpRequest`, `sendBeacon`) and WebSocket text that a page sends in its first moments wait for your rules, however slow the computer is. Forms, addresses and binary WebSocket messages do not wait.
- Notices when the browser has lost the script that protects pages: registers it again and loads the page once more. If that does not help, the icon shows `!`.
- Keeps your exceptions, blocked sites and Benji addresses out of the page, where a site could read them.
- Applies screen geometry first. Every transformed payload receives a deterministic synthetic resolution that is guaranteed not to equal any resolution observed in that original payload.
- Presents a coherent blend-in identity across Navigator fields, payload browser fields, WebGL vendor/renderer strings, User-Agent Client Hints, and wired Benji endpoint request headers. The synthetic client is the most common plausible one in the target population, never a rare or legacy one: anonymity is the size of the crowd you are inside, so a near-extinct identity would shrink the anonymity set toward one. Low-entropy client hints are set to values consistent with the advertised User-Agent rather than removed, because a Chromium client that sends no `sec-ch-ua` is rarer than one that sends the ordinary values.
- Excludes the host browser's real timezone, UTC offset, screen dimensions, and pixel ratio when selecting a synthetic profile. Language is `en-US` for every user.
- Takes the browser name and version from the browser it runs in: Brave presents Brave, and stays current when Brave updates.
- Uses synthetic IANA timezone profiles without daylight-saving transitions so timezone names and offsets cannot contradict each other seasonally.
- Presents the same ordinary CPU, memory, touch, and color-depth values for every user, because a browser that reports none is itself rare.
- Shapes the graphics card name, high-resolution timers, Date, Navigator, Intl, Temporal, screen metrics, NetworkInformation, tracker keys in page storage, and referrer. A site that names a time zone or language still gets the one it names; only the defaults change.
- Leaves canvas and audio to Brave, which varies them itself. In other Chromium browsers it varies an exported copy and never alters the page's own picture.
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

Benji is the precision tool for a known tracking or analytics URL that deserves custom protection beyond the normal Essential, Balanced, or Active Data Poisoning level. The interface counts armed URLs and recorded body changes in recent activity. A URL counts toward the progress bar only after the extension records a real `benji_modify` transformation for that armed rule.

Use `Edit wiring` on a saved Benji to replace the exact network URL it watches. Saving removes the old URL from that rule, arms the new URL, recalculates its private endpoint token, rebuilds browser network rules, and regenerates the stored WORM object without changing the Benji's poisoning choices. The separate `URL value shown inside poisoned data` field applies only to recognized URL fields within intercepted payloads.

Benji may be wired to any HTTP(S) origin and path. The URL does not have to appear in Recent activity, match a built-in detector, or have been blocked. Select `Wire any URL` or enter it directly. Query parameters and fragments are deliberately excluded from the rule so transient identifiers do not become part of persistent configuration. Compatibility bypasses remain authoritative.

The primary interface is the Fight back loop: choose a real collector or paste its URL, choose Full counterplay, Identity shuffle, or Trail diversion, then `Wire Benji`. Raw transformation categories remain available under `Tune the details`. A waiting target states which counterplay is armed. With logging enabled, Request changed means a local body comparison was recorded. Each preview is limited to 16,384 characters and may contain private information. It cannot establish remote delivery.

The Data transformation workshop includes a free-form wildcard counterplay for recognized brand, organization, and vendor fields. A single entry is used exactly; multiple entries form a deterministic rotation. This changes only compatible existing fields. For a response aimed at one collector instead of every compatible transformed request, use Benji's `Organization names` control.

## Collector Directory and Deletion Desk

PrivateNESS includes `collector-catalog.json`, a bundled, portable knowledge base that maps verified network domains to organizations and products. When a known URL is entered or selected from activity, the interface shows the organization, product, complete observed hostname, website, privacy policy, official request route, and the date of the bundled catalog. A user's manually entered collector name is never overwritten. An unmatched domain remains explicitly unidentified; PrivateNESS does not infer ownership from a suggestive hostname.

The Deletion desk searches the same bundled directory and distinguishes direct consumer request routes from analytics processors where the website or app operator must identify the end user and submit the deletion. It records only a user-selected case status in `chrome.storage.local`: official route opened, request sent, follow up, or complete. Opening a link marks only the route as opened. PrivateNESS does not submit requests, bypass identity verification, claim completion, or send case data to a PrivateNESS service. The complete directory can be downloaded and all local case history can be erased from the interface.

The Deletion desk can also prepare a strict cleanup packet for the separately installed PrivateNESS cleanup MCP. The user selects removal, suppression, or correction and supplies up to 25 independent references already known by the collector. The packet contains the collector ID, action, references, optional factual note, and explicit authorization for `cleanup_prepare`. It has no field describing whether a reference is natural or derived and no field linking the references to the browser user.

Every exported packet conforms to the bundled `cleanup-packet.schema.json`; the same schema ships with the cleanup MCP service.

Preparing a packet is not submission. The extension only copies or downloads reviewed JSON and never contacts the cleanup service. The separate MCP validates its own collector registry, requests exact NCH authorization through `mod_402` only when a real machine adapter exists, and requires a second explicit `SUBMIT` before delivery. Manual-only collectors return their official route without requesting payment.

Every WORM object is validated against the WORM Benji schema-v1 structure before it can be resolved into controls, wired, copied, or downloaded. Persisted WORM XML is regenerated canonically from normalized structured rules by the service worker; externally supplied XML strings are not trusted. The portable schema is included as `worm-benji.xsd`.

Use `Wire Benji` on an observed event or enter an exact HTTP(S) origin and path in the Benji endpoint controls. Each binding is stored locally. Configuration export omits Benji bindings. Site exception lists may still contain private paths.

Activity displays the origin and path. Query strings and fragments are omitted from the endpoint mapping. Persisted logs continue to store only keyed URL tokens. Activity rows whose private URL mapping expired with a previous browser session are omitted instead of showing a broken or guessed URL.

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

The intended behavior for supported JSON and URL-encoded fields is described below. Other formats, including binary and multipart bodies, are outside the tested scope and may be disrupted by a matching rule.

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
- `rules_analytics.json`: DNR removeParams and block rules.
- `page.js`: the thin layer inside the page. Browser surface, and hooks that ask `content.js` about each request. Holds no settings.
- `content.js`: runs beside the page, out of its reach. Request matching, payload transformation, activity events, link cleaning.
- `options.html`, `options.js`: options UI, local counters, logs, export/import.
- `live.html`, `live.js`: live local event stream.
- The source archive retains older unused files for comparison. The packaged extension excludes the legacy logger, popup and background scripts.
- `PRIVACY.md`, `privacy.html`: zero-collection privacy policy.
- `PLATFORM.md`: binding client-only architecture and Android parity contract.
- `collector-catalog.json`: bundled collector ownership and privacy-route knowledge base.

## Limits

- A determined site can still work out that something is protecting you. It cannot read your settings or the extension's address.
- Service workers are refused, because nothing can be put in front of them. Sites then have no push messages, no offline use and sometimes no large downloads or streams. A few sites also lose other workers, because they accept only their own. If you need that on a site, except it: it then sees the real values.
- A service worker that a site installed before PrivateNESS, or while it was excepted, stays and sees the real values. `Clear browser data`, `ServiceWorkers` in the settings removes it.
- A shared worker is shared within one page, not between tabs.
- A page can open a pop-up of its own site and, from there, ask how a given address would be treated. It gets no list. Frames give no such answer.
- A frame that comes back from another site shows the real values until the first text of its page arrives.
- A frame put in through `select.options[0] = …` shows the real values until the page's script pauses. Browsers let nobody step in there. All other ways to insert a frame are covered.
- Style sheets can still measure the real screen and pixel ratio.
- The page's language, system and time zone are changed, but ordinary requests carry the browser's real language and system. Set Brave to English (United States) to make the language agree. On Linux and macOS the system does not agree.
- The extension uses the current Chromium major version on selected surfaces and targets a Windows-like profile. Browser and operating system differences can remain visible.
- MV3 cannot alter Chromium's TLS handshake, HTTP/2 behavior, IP address, or every browser implementation detail. The extension does not provide network anonymity.
- MV3 limits request-body manipulation; page-world hooks cover web APIs, while DNR covers URL/header-level behavior.
- Whitelisted origins bypass suppression and poisoning.
- Some high-traffic services are not hard-redirected for compatibility; Strict mode still applies page-world shaping where possible.

## Development

Edit files, then reload the unpacked extension from `brave://extensions` or `chrome://extensions`. Use the options page and live log to inspect real local events.
