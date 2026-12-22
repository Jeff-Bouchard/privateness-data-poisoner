# PrivateNESS privacy policy

Desktop version 0.23.0 · 22 December 2026

## What happens while you browse

PrivateNESS runs in your browser. It has no analytics service or extension account. It does not send your browsing history or activity log to the developer. It does not prevent websites from collecting data.

The extension has permission to work on websites you visit. Its bundled scripts can change selected browser readings, links, headers and supported analytics requests. The browser can block or redirect some requests. Active Data Poisoning and exact Benji rules may send changed values to the original destination. A site can still see unchanged fields and other information, including your IP address. Never put a password or personal detail in replacement text.

Page protections start before a page's own code. A page cannot read your settings, but its scripts can still interfere with browser-facing behavior. Some sites may stop working as expected. Pausing takes effect on open pages at once. Links already cleaned will stay changed until reloaded.

## What stays in your browser

Your rules, saved addresses, replacement text and preferences are kept in extension storage. The optional Emercoin RPC password is saved locally under a separate key. It is not included in settings exports. Protect access to your browser profile.

Logging is off by default. Turning it on records up to 100 recent events, counters and keyed identifiers on this device. While logging is on, the extension can capture endpoint paths and request previews that contain sensitive values. The previews are made on the extension's side, out of the page's reach. The extension keeps the path lookup and comparisons in memory for the browser session. Previews can be incomplete and show up to 16,384 characters per side. They cannot confirm receipt by another computer.

Diagnostics also turns on logging. It suspends request modification and blocking while active. Turning off logging ends diagnostics. Clear logs removes recorded events, previews and counters. Turning off logging, pausing protection or restarting the browser also clears activity. These actions leave saved rules and deletion cases intact.

## What you can choose to share

- A settings export includes your protection level, browser controls and site lists. These lists may identify sites or paths you use. Review the file before sharing. Suite addresses, wallet connections, Benji bindings, logging choices and request comparisons are excluded.
- The Deletion desk stores case IDs, statuses and update times locally. Clearing case history is separate from clearing activity. A cleanup packet can include references and your notes. You decide whether to copy or download it. PrivateNESS does not submit the packet.
- While the Suite page is open, it checks the configured Suite address for status. The default address is on this computer. Connecting opens a tab. Skywire links put the node and any invite after the hash sign. The initial web request excludes that part, but the page and its scripts can read it. Use a trusted desk. The extension saves the node address without the one-time code. The browser may keep the opened link in history.
- When you request a WORM lookup, the extension tries local Emercoin Core first. If fallback is enabled and the local read fails, the requested name or listing prefix goes to the configured HTTPS service. Its default is emerapi.info. The service also sees ordinary connection metadata. You can turn fallback off.
- Publishing requires a separate review and the word PUBLISH. The selected name, endpoint and complete policy can become public blockchain data. The local Emercoin wallet may spend a fee. A timeout can leave the outcome uncertain. Check the wallet before retrying. Public fallback is for reads only.

## Clearing browser data

Clear browser data affects the current profile. Review the time range and selected categories before confirming. It can sign you out of websites. Clearing download history does not delete downloaded files. Files and clipboard contents you created are outside the extension's activity log.

## Contact

privacy@privateness.network
