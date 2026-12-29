# Changelog

All notable changes to this project will be documented in this file.

## [0.23.3] - 2026-12-29

- Workers from any address, shared workers, workers inside workers and sound worklets show the presented values. Their scripts find their own address and relative addresses as before.
- What cannot be covered is not started: service workers, and workers on sites that forbid prepared ones. README, Limits, says what a site then lacks.
- Please update: replace the files in the folder, press the reload arrow on the browser's extensions page, then reload open pages.
- New test: `tests/worker-doors-verification.js`.

## [0.23.2] - 2026-12-29

- A new frame or pop-up shows the presented values before the page's next line, however a page reaches it: by element, by number or by name. The same when it goes on to its next page. README, Limits, names the two exceptions.
- The extension notices when the browser has lost the script that protects pages, which can happen right after installing. It registers the script again and loads that page once more. If that does not help, the icon shows `!`.
- Requests with a body and WebSocket text that a page sends before your rules have arrived now wait for them without a time limit. A request that cannot wait fails, as it does without a connection. When a value cannot be rewritten, the body is left out.
- Inside frames the two halves of the extension no longer greet each other in a window that a page may have changed. A page that listens there gets no answers.
- Settings saved in the first moments after installing are kept.
- A blank pop-up shows the same values as the page that opened it.
- Please update: replace the files in the folder, press the reload arrow on the browser's extensions page, then reload open pages.
- New tests: `tests/frame-doors-verification.js` tries every method and setter of the browser that can insert a frame, `tests/next-page-verification.js` watches frames and pop-ups while they change pages, `tests/late-rules-verification.js` lets the rules arrive late, `tests/lost-script-verification.js` takes the script away.

## [0.23.1] - 2026-12-29

- Page protection is there after the browser was closed and opened again, also on the page that opens together with the browser. `page.js` and `content.js` now find each other in whichever order the browser starts them.
- If you use 0.23.0, please update: replace the files in its folder, press the reload arrow on the browser's extensions page, then reload open pages.
- New test: `tests/start-order-verification.js`.

## [0.23.0] - 2026-12-22

Built on the 0.22.2 RC1 review below.

- Protection now runs before a page's first line, in every frame, and in workers a page builds from its own text. Before, sites could read the real values at page start or through any small frame.
- A page can no longer read your exceptions, blocked sites or Benji addresses. Matching and rewriting moved out of the page into the extension's own side.
- Pages no longer see a marker property, replaced function text or the extension's address in error messages. The extension no longer exposes any file to web pages.
- The real time zone no longer shows through `Date` text, hours, old dates, parsed dates or `Temporal`. All answers match a browser that really lives in the zone shown.
- Sites get the time zone and language they ask for. Before, an explicit UTC time or a French price was replaced by the presented zone and English.
- Fixed `WebSocket.OPEN` and its companions being missing, which stopped live connections on some sites. Fixed date subclasses and `constructor` checks.
- Requests the extension does not understand (binary, plain text, compressed) are sent byte for byte. Before, some were replaced by `{}`. Forms with files, one-object-per-line data and blobs are now handled.
- In Brave, canvas and audio are left to Brave. The second layer altered a page's own picture on every export.
- Wallet publishing, checked against Emercoin Core 0.8.8: a name given to someone else is now recognized as not yours, a record changed after review is detected by its transaction, a name waiting for a block is explained, and Core's own error text is shown.
- Removing an exception now also removes the exact host added with it. Before, tracker blocking stayed off for that host.
- `ref` and `referrer` are removed only when you follow a link to another site. Removing them everywhere gave wrong answers on services such as GitHub. Paths named `/events`, `/track` and `/p2` are blocked only for third parties.
- Suite invites that name a port ask first instead of being refused, because every invite the Suite writes names one.
- New switch: Hide my time zone and language.
- Tests that used a pretend wallet or a pretend Suite were replaced by tests that start the real ones.

## [0.22.2 RC1] - 2026-12-22

- Replaced the page-readable configuration element with a filtered policy delivered through the scripting API. Local storage is limited to extension contexts. Sensitive operations require messages from the extension interface.
- Restored the logging controls and synchronized them with diagnostics. A comparison indicates a local change. It cannot establish receipt by a collector.
- Made Benji matching exact for origin and path, including path case. Preserved untouched Request bodies and repeated form fields.
- Kept portable settings separate from private connections, logging consent and Benji rules. Removed the unused master password prompt and unsupported options.
- Added a review step for clearing browser data. Nothing is selected initially. The initial time range is one hour.
- Bound prepared WORM writes to the wallet address, RPC user and existing record snapshot. Concurrent confirmations can consume a plan only once. Redirects are rejected.
- Rejected invalid Suite status data and unsupported Skywire ports. Invites identify the receiving desk before opening.
- Added desktop regression tests, corrected icons and aligned both privacy notices. This is a local candidate for review.

## [0.22.1] - 2026-12-21

- In Brave, the extension now presents Brave: name, version, language list and `Sec-GPC` all match what Brave itself sends. 0.22.0 claimed Google Chrome 140 while Brave's ordinary requests said Brave 159.
- Name and version are read from the running browser in one place, used by page, payload and wired request headers, so they stay current when Brave updates.
- Fixed the graphics card codes, which were off by one: sites asking for the maker received the real one, and the model answer was not a model name.
- Every user now presents the same language, `en-US`. Before, a page could say `ja-JP` while its wired request said `en-US`.
- CPU count (8), memory (8), touch points (0) and color depth (24) now have ordinary values. They were missing or unusual, which no real Brave on Windows does.
- The plugin list is left to the browser: Brave randomizes it itself. An emptied list stood out.
- Network information uses values Chromium can report. Brave does not expose it at all.
- Wired requests keep the `Sec-Fetch-*`, `Priority` and `Sec-GPC` headers Brave sends, and carry client hints only to secure addresses.
- Fixed activity log entries overwriting each other when two arrived together. A delivered counterplay could be missing from the log, although the data had been transformed.

## [0.22.0] - 2026-12-21

- Added the NESS Suite page: one Connect button that opens the user's own Suite on this computer, or through Skywire in a tab when it is elsewhere.
- Uses Skywire in a tab exactly as Skycoin publishes it (skywire.dev by default, or the user's own desk). No Skywire code is copied or modified.
- Accepts the Suite console's invite links. The one-time code is used once and never stored; the node address is left out of configuration exports.
- Opens Skywire with the node address after `#`, so the site serving the desk receives neither the address nor an invite code.
- Leaves the user's own Suite and the Skywire desk untouched by payload, fingerprint and blocking rules.
- Shows Skywire, Yggdrasil and I2P as reported by the Suite. A check that could not run says so and is never shown as a pass.
- Warns when a saved address has a port, because Skywire's tab browser currently ignores it and opens port 80.
- Merged the two diverged 0.21.0 builds: activity logging off by default, and the common Chrome identity instead of Internet Explorer 11.
- Fixed that Chrome identity contradicting itself: about 28% of sites saw macOS in the page and Windows in wired request headers. Both now say Windows.

## [0.21.0] - 2026-08-13

- Added a local Deletion desk packet builder for removal, suppression, and correction requests using independent collector-side references.
- Cleanup packets are strict `cleanup_prepare` MCP inputs and contain no identity-classification or user-linkage field.
- Packet export requires an explicit authorization action and clearly distinguishes preparing a packet from submitting it.
- The extension remains pure client: it copies or downloads the reviewed JSON and never contacts the optional cleanup service itself.
- Added documentation for the separately installed cleanup MCP and its exact NCH `mod_402` capability boundary.

## [0.20.0] - 2026-08-13

- Wire Benji now creates its canonical WORM schema-v1 object immediately and pre-fills the exact armed binding, complete NVS name, XML, and lease fields.
- Added explicit Emercoin NVS publication through the configured local Core wallet using only `name_new` and wallet-owned `name_update`; EmerAPI remains read-only.
- Added a two-step on-chain authorization with exact operation, name, XML byte count, lease, SHA-256 preview, a two-minute frozen plan, and required `PUBLISH` confirmation.
- Revalidates canonical XML, binding state, NVS name state, and wallet ownership immediately before writing; another wallet's active name is rejected.
- Tightened `worm-benji.xsd` so schema version 1 is required and names, tags, and organization lists have explicit bounds.
- Added a direct `Publish WORM` action to each armed Benji and fixed it to open both the Technical workshop and WORM workshop.
- Reframed custom organization replacements as `Tell them yourself`: one exact replacement or a deterministic wildcard rotation, with a direct jump to Benji for one-collector targeting.

## [0.19.0] - 2026-08-13

- Added a bundled collector knowledge base with 14 evidence-backed organization records, full domains, websites, privacy policies, and official privacy or deletion routes.
- Collector URLs now identify known infrastructure automatically and fill the collector name without overriding a user's own name.
- Unknown network destinations show their complete hostname and remain explicitly unidentified instead of receiving a guessed owner.
- Added a local-only Deletion desk that distinguishes direct consumer routes from requests that must go through the website or app operator.
- Added local case states for opening an official route, sending a request, follow-up, and completion; opening a route never falsely marks a request as sent.
- Added controls to download the portable collector directory and erase all local deletion-case history.

## [0.18.1] - 2026-08-13

- Made the pure-client architecture a binding product requirement: no application server, hosted backend, local proxy, native host, relay, or telemetry service.
- Defined Firefox for Android as the mobile extension target because Chrome for Android cannot install extensions.
- Required full Android parity for the transformation engine, Benji, WORM, proof, privacy, and interface instead of a reduced mobile mode.
- Clarified that temporary local servers belong only to automated tests and are never packaged or required at runtime.

## [0.18.0] - 2026-08-13

- Rebuilt the interface around a primary, open Fight back experience rather than burying Benji under Advanced tools.
- Added a direct collector-to-counterplay-to-proof journey with the plain promise: "They take data. You choose what they get."
- Added Full counterplay, Identity shuffle, and Trail diversion presets with plain-language impact summaries.
- Moved raw transformation switches behind Tune the details and moved WORM, diagnostics, exceptions, and browser controls into Technical workshop.
- Changed activity actions to select a real collector for review instead of immediately wiring hidden checkbox state.
- Added a truthful Counterplay delivered reward state driven only by a real `benji_modify` event.
- Added one-click exact proof from every delivered Benji and renamed the comparison view around what the collector tried to take versus what left the browser.
- Added distinct armed, delivered, proof, score, toast, and reduced-motion states across desktop and mobile.

## [0.17.0] - 2026-08-13

- Made arbitrary URL wiring explicit: a Benji can target any complete HTTP(S) origin and path even when it never appeared in activity and was never blocked.
- Added a direct Wire any URL action that focuses the manual URL control.
- Added strict WORM Benji XML schema-v1 validation for generated, resolved, wired, copied, and downloaded objects.
- Rejects malformed XML, DTD/entity declarations, wrong structure, unknown elements or attributes, missing required attributes, invalid booleans or URLs, duplicate endpoints, and oversize objects.
- Service-worker persistence now discards supplied WORM strings and regenerates canonical XML from normalized structured Benji rules.
- Added the portable `worm-benji.xsd` schema and visible validation state in the WORM workshop.

## [0.16.0] - 2026-08-13

- Added functional inline Edit wiring controls for every saved Benji.
- Retargeting now replaces the watched exact URL, regenerates its WORM object, recalculates its private URL token, and rebuilds active browser rules.
- Added duplicate-URL validation and restores the previous wiring when an update fails.
- Clearly separated the watched network URL from URL values replaced inside recognized poisoned payload fields.
- Gave the Benji loop warmer game language and more expressive armed, waiting, switched, and proved states.
- Moved Emercoin RPC and WORM sharing controls into a separate collapsed WORM workshop.

## [0.15.0] - 2026-08-13

- Made Benji's purpose visible in the extension: precision protection for one exact network URL beyond the normal protection level.
- Added a simple three-step Benji flow from Recent activity to wiring to real proof.
- Added truthful armed and proved-this-session counts; proof requires an actual `benji_modify` event.
- Added an immediate Protection armed confirmation and a short visual highlight after a rule is successfully saved and activated.
- Replaced technical success wording with plain-language protection status while retaining actionable errors.

## [0.14.1] - 2026-08-13

- Added plain-language, touch-accessible help for Wire Benji and Benji armed.
- Clarified that wiring saves one exact-URL rule and that an armed Benji waits for matching traffic without creating requests.
- Added visible armed and paused status explanations to every saved Benji rule.
- Added descriptive hover and focus help to Benji controls in the activity table and custom-rule form.

## [0.14.0] - 2026-08-13

- Adopted Attribution Resistance as the formal product and engineering term.
- Defined the objective as reducing individual distinguishability without reducing individual agency.
- Removed the rejected terminology from UI, documentation, runtime identifiers, scripts, tests, and source paths.
- Migrated saved poisoning objectives to `attribution_resistance` while preserving mode behavior.

## [0.13.2] - 2026-08-13

- Set the default Emercoin NVS namespace to `worm:` and migrated the previous built-in `worm:benji:` default.
- Consolidated WORM record resolution and prefix listing into one NVS name-or-prefix field.
- Added an explained WORM object example using the reserved `.example` domain and explicit inspection-before-wiring comments.
- Attached complete URLs transiently to current-session activity responses and omitted rows whose private URL mapping expired with an earlier browser session.
- Kept persistent logs tokenized with no raw URLs.

## [0.13.1] - 2026-08-13

- Renamed the public protection levels to Essential, Balanced, and Active Data Poisoning.
- Kept the existing baseline, moderate, and strict configuration values for backward compatibility.
- Updated level descriptions to state plainly when selected tracking data is actively transformed.

## [0.13.0] - 2026-08-12

- Rebuilt the options page around one protection switch and three plain-language levels: Gentle, Balanced, and Strong.
- Moved activity details and technical controls behind clear, optional disclosures.
- Renamed implementation-facing labels while preserving the underlying protection modes and advanced capabilities.
- Protection-level changes now save immediately and the page reports a calm, current protection state.
- Simplified the extension name and description shown by the browser.

## [0.12.3] - 2026-08-11

- Kept the private token-to-URL lookup in extension session storage so full Event URLs survive Manifest V3 service-worker suspension.
- Continued excluding raw URLs from persistent local logs, configuration exports, and packaged files.
- Cleared session URL mappings together with Events and on browser restart.
- Cleared unresolvable event rows once when upgrading from an older extension version.

## [0.12.2] - 2026-08-11

- Added a built-in YouTube compatibility boundary covering YouTube pages, embeds, media delivery, image assets, and API traffic.
- Disabled page-world browser-surface patching on YouTube and YouTube NoCookie pages.
- Excluded YouTube destinations and initiators from static query rewriting and analytics interception.
- Refused Benji endpoint wiring against YouTube's critical service domains.

## [0.12.1] - 2026-08-11

- Acquires HTML and Offscreen 2D canvas contexts with `willReadFrequently: true` while preserving caller-supplied context attributes.
- Prevents Chromium's repeated `getImageData` readback warning from being attributed to the canvas poisoning wrapper.
- Forwards every `getImageData` argument, including optional pixel-format settings, to the native implementation.
- Added a real-Brave verification covering repeated readbacks, retained context attributes, canvas export, and the absence of readback warnings.

## [0.12.0] - 2026-08-11

- Shows complete resolved URLs in Benji controls, Events, Live log, and Before/After metadata without abbreviating them; keyed URL tokens remain internal and persisted logs still contain no raw URL.
- Wire Benji now creates and stores a WORM object containing the exact URL and its custom poisoning policy.
- Added endpoint-specific controls for screen geometry, browser identity, direct identifiers, private URLs, geography, organizations, and reputation fields.
- Added endpoint-specific replacement URL and organization-name values.
- WORM `<poisoning>` policies now round-trip through XML, local binding storage, and the active beacon/fetch/XHR/WebSocket payload mutation path.
- Internet Explorer request headers are applied only when browser-identity poisoning is enabled for that Benji URL.

## [0.11.0] - 2026-08-11

- Added read-only WORM endpoint object resolution and NVS prefix listings for Benji controls.
- Emercoin reads now try the user's local Emercoin Core JSON-RPC endpoint first, then optionally fall back to `https://emerapi.info/graphql`.
- Added a canonical WORM `<hub>`/`<node>` endpoint template with copy and download actions.
- WORM records are inspected before use and require a separate Wire action; expired records cannot be wired.
- Stores the local RPC password under a separate extension-local secret key that is never returned by configuration APIs or included in configuration exports.
- Restricted the Emercoin integration to read-only `name_show` and `name_filter` calls.

## [0.10.0] - 2026-08-11

- Removed every extension-added request-body field, including objective, transform order, partition, cohort, timestamps, request IDs, jitter, activity, funnel, source, PII, and debugging markers.
- Strict payload rewriting now changes only recognized values on keys that already exist in the intercepted body.
- Preserves form key count, duplicate keys, ordering, and opaque values; untouched bodies are returned byte-for-byte.
- Removed giveaway replacement text such as `Cohort Member`, `Cohort Activity`, `cohort-project`, and reserved cohort URLs.
- Added real-browser JSON and form assertions proving the endpoint receives no self-identifying fields and the local Before/After records exactly match intercepted and transmitted bodies.

## [0.9.0] - 2026-08-10

- Fixed broad key matching that corrupted `browser_languages`, repository IDs/NWO values, repository booleans, and identity hashes into unrelated types.
- Added typed transformations for repository IDs, repository owner/name values, booleans, hashes, edge regions, staff flags, browser languages, and fingerprint dimensions.
- Replaced raw `topLevelSite::trackerOrigin` metadata with an opaque deterministic partition token.
- Persona selection now excludes the host and intercepted timezone, UTC offset, locale, screen geometry, pixel ratio, and color depth.
- Patched `Intl` default locale/timezone surfaces and `Date#getTimezoneOffset()` so page scripts cannot recover the host timezone through those APIs.
- Removed locale, timezone, and full user-agent duplication from cohort metadata.
- Suppressed Chromium-only hardware concurrency, device memory, and touch-point values rather than creating rare synthetic combinations.
- Added real-browser assertions that the ephemeral Before value equals the intercepted body and After equals the body received by the endpoint.
- Removed the unused alternate schema module from the web-accessible portable runtime so `injector.js` is the single poisoning implementation.

## [0.8.0] - 2026-08-10

- Made screen geometry the first explicit payload transform and record the order in `poise_transform_order`.
- Replaces screen, browser, and viewport resolution fields with a deterministic synthetic profile guaranteed to differ from all resolutions observed in the original payload.
- Added a coherent Internet Explorer 11 identity across Navigator surfaces, recursive payload fields, schema-specific query parameters, and cohort metadata.
- Wired Benji endpoint DNR rules now set the actual outbound `User-Agent` request header to IE11 and remove Chromium User-Agent Client Hint headers.
- Shapes pixel ratio, color depth, touch points, browser language arrays, timestamps, and timezone-offset fields to reduce residual fingerprint accuracy.

## [0.7.0] - 2026-08-10

- Replaced augmentation-only poisoning with recursive sanitization before cohort metadata is attached.
- Rewrites private page/repository URLs, page titles, names, account identifiers, actor identifiers, email addresses, phone numbers, and organization fields.
- Added deterministic high-standing trust, reputation, credit, social-credit, reliability, compliance, and generic score handling; risk and fraud scores are shaped downward.
- Restricted synthetic geography to a positive allowlist of Canada, the United States, the United Kingdom, Australia, New Zealand, Germany, France, Japan, and Singapore.
- Added an ephemeral before/after payload inspector. Sensitive comparisons use Chromium's in-memory extension session storage and are not persisted to disk.
- Replaced persisted raw request and initiator URLs with keyed endpoint/source tokens and purged legacy raw URL logs on upgrade.
- Configuration export now omits exact Benji endpoint bindings to prevent private paths from leaking into portable JSON files.
- Removed duplicate fetch/XHR wrappers that could apply poisoning twice.

## [0.6.0] - 2026-08-10

- Added persistent Benji buttons wired to exact HTTP(S) endpoint paths.
- Armed bindings force matching beacon, fetch, and XHR payloads through deterministic cohort poisoning.
- Added DNR passage rules for armed endpoints while preserving higher-priority explicit blacklist blocks.
- Added real observed-event state to each binding; button presses do not manufacture endpoint traffic or success records.
- Added `Wire Benji` actions to captured event rows and included endpoint bindings in configuration export/import.

## [0.5.0] - 2026-08-10

- Reframed the extension around deterministic attribution resistance.
- Added explicit strict-mode poisoning metadata:
  - `poise_objective`
  - `poise_partition`
  - `poise_cohort`
  - `poise_individual_signal`
- Tied strict-mode payload shaping to `KEY::topLevelSite::trackerOrigin`.
- Replaced old marker language with `poise_debug_marker`.
- Removed non-runtime artifacts from the portable package.
- Updated options and live logs to preserve full URLs instead of shortening them.
- Documented browser-extension limits and the native capture/verifier boundary.

## [0.4.0] - 2026-02-07

- Live Log (tab)
  - Reuse an existing `live.html` tab instead of opening duplicates.
  - Display remote endpoint URLs (not `live.html`) and support type filters.
- Default profile
  - Default mode is now Strict + Data Poisoning (Options UI + default config).
- Data poisoning (Strict mode)
  - Opt-in debug marker injection into poisoned telemetry payloads.
  - Partitioned persona seeding to reduce cross-site correlation (top-level site + tracker origin).
  - Additional synthetic funnel / attribution fields to degrade profiling pipelines.

## [0.3] - 2025-08-23

- Global RCE-Resistance and Hardening
  - Added strict MV3 CSP for extension pages: `script-src 'self'; object-src 'self'; base-uri 'none'; frame-ancestors 'none'`.
  - Enforced anti-RCE ESLint rules (`no-eval`, `no-implied-eval`, `no-new-func`, `no-script-url`).
  - Simplified `live.js` to use `textContent` directly; removed redundant HTML escaping.
  - Documentation updates: `README.md` security model and linting, `PRIVACY.md` security section.
  - Set `minimum_chrome_version` to `100` in `manifest.json`.

## [0.2]

- Options UI refinements and threat logging improvements.

## [0.1]

- Initial MV3 extension with DNR rules, injector protections, and options page.
