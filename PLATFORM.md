# PrivateNESS Platform Contract

This document defines product constraints. A release that violates them is not PrivateNESS.

## Pure Client

PrivateNESS is a browser extension whose protection engine, configuration, event handling, evidence, and interface run on the user's device.

The runtime must not require or ship:

- an application web server or hosted backend;
- a companion daemon or native-messaging host;
- a local interception proxy, VPN, TUN, or packet filter;
- a telemetry, account, relay, synchronization, or remote configuration service;
- remotely hosted executable code.

Temporary HTTP servers used by automated browser tests are test fixtures only. They must not appear in production archives or be required after installation.

Optional WORM discovery and publication do not turn PrivateNESS into a server-backed product. The extension is the client. A lookup is made only when the user asks to resolve or list an Emercoin NVS record. It tries the user's local Emercoin Core RPC first and may use the configured public EmerAPI read fallback. A write is made only after the user prepares an exact schema-verified WORM, reviews the frozen operation and digest, and types `PUBLISH`; writes go only to the configured local Core wallet. Protection continues without either source. Browsing traffic, proof bodies, and PrivateNESS telemetry are never sent to them. Publishing deliberately makes the selected endpoint binding and policy public through Emercoin NVS.

The NESS Suite page is an optional doorway, not a dependency. The Suite and Skywire are separate programs that the user runs or chooses to open. The extension checks the configured Suite address only while the Suite page is open, opens it in a normal tab, and works fully without either one. No Skywire code runs inside the extension.

The optional cleanup MCP is a separate product and deployment boundary. The extension never requires, discovers, or calls it. The Deletion desk may export a user-reviewed cleanup packet to the filesystem or clipboard; handing that packet to an MCP client is a later explicit act outside the extension. Core protection, Benji, WORM, and local case tracking remain fully functional without the service.

## Android Parity

Android is a first-class target, not a companion app and not a reduced mode. The supported delivery path is a Firefox-for-Android WebExtension because Chrome for Android does not install browser extensions.

The Android package must share the production engine and provide the same:

- Essential, Balanced, and Active Data Poisoning modes;
- fingerprint-surface shaping and schema-preserving payload transformation;
- arbitrary-URL Benji wiring and counterplay selection;
- strict WORM XML validation and explicit local-Core Emercoin lookup and publication;
- complete unshortened URL display in current-session views;
- truthful delivered state and exact local before/after proof;
- compatibility bypasses, including the rule not to break YouTube;
- local-only settings, private in-memory comparisons, and zero collection;
- responsive Fight back interface and technical workshop.
- bundled collector identification, official privacy routes, and local-only Deletion desk case tracking.

Browser-specific manifests and background lifecycles may differ, but product behavior and privacy guarantees may not. Chromium uses a Manifest V3 service worker. Firefox uses its supported background-script environment. Platform adapters must remain thin; policy, transformation, WORM, and proof logic stay shared.

No Android release may claim parity until the complete desktop behavior suite passes in Firefox for Android on an emulator and a physical device, including browser restart, process eviction, offline operation, arbitrary-URL delivery, exact before/after evidence, and YouTube playback.

## Browser Boundary

PrivateNESS acts only on traffic and browser surfaces reachable through supported extension and page-world APIs. It does not claim Wireshark-level visibility, system-wide interception, TLS fingerprint replacement, or protection for traffic from other applications. Those capabilities would require native infrastructure and are intentionally outside this client-only product.
