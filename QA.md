# PrivateNESS 0.23.1 quality report

29 December 2026. Desktop, Manifest V3. 0.23.0 plus one change: protection does not depend on which of `content.js` and `page.js` the browser starts first.

**Verdict.** Ready to use from a separate browser profile. 15 of 16 tests pass in Chromium 159 on Linux, against Emercoin Core 0.8.6 and the real NESS Suite. The YouTube playback test could not run: YouTube asks this server to sign in, with or without the extension. Not submitted to a store.

## Checked for 0.23.1

- Installed by hand with "Load unpacked", then the browser really closed and opened again: page, frames and workers show the presented values, also on the page that opens together with the browser. Chromium and Brave on Debian 12 and 13, Edge on Windows Server 2022 and 2025.
- `tests/page-protection-verification.js`, all of it, in a browser restarted this way.
- `tests/start-order-verification.js` runs both orders. Protection of 0.23.0 depended on the order, and this test shows it.

The rest of this report was written for 0.23.0 on 22 December 2026, tested in Brave 159.1.101.67 and Chromium 159 with Emercoin Core 0.8.8.

## What RC1 got right and is kept

Settings no longer sit in the page's document. Logging controls work. Clearing browser data asks first and starts from nothing selected. Import keeps private rules. Benji matches one exact path. A prepared wallet write is used once.

## What was still wrong in RC1

Each line was observed in Brave with RC1 installed, then checked again in 0.23.0.

| Seen in RC1 | 0.23.0 |
|---|---|
| A site could read the user's exception list and private Benji addresses by watching common JavaScript helpers. | They never enter the page. |
| Real processor count, system and time zone readable at page start, through any small iframe, and in workers. | Protected from the first line, in every frame, and in workers built from the page's own text. |
| `new Date().toString()` and hours showed the real time zone. | 60,120 clock results match a Brave really set to the shown zone, over five zones. |
| `WebSocket.OPEN` was missing, so some live connections never sent. | Present. |
| A page asking for UTC got the presented zone, and French prices came out in English. | The page gets what it names. |
| Every page could see a `__pn_` marker. | No marker, no readable extension address, no file exposed to pages. |
| A plain text body to a Benji address became `{}`. | Sent byte for byte. |
| `?ref=` was removed from every request, which changes answers on services that use it. | Removed only when following a link to another site. |
| Every Suite invite was refused, because the Suite writes a port into each one. | Asks first, and says what the port means. |

## What the real Emercoin Core showed

RC1 tested publishing against a small program that imitated a wallet. Against Emercoin Core 0.8.8:

- A name already given to someone else passed the ownership check. Core lists it, marked `transferred`. Now refused.
- The "record changed since review" check compared an empty transaction ID with an empty one, because `name_filter` does not return it. Now read with `name_show`.
- A name waiting for a block looked free. Core would have refused the write, and the extension would have shown only "HTTP 500". Now explained before confirmation.

## Also checked

- 18 public sites with and without the extension. 13 loaded the same. Wikipedia, Reddit and CBC refused or timed out here either way or gave no useful page. DuckDuckGo timed out once and then loaded. Telegram's login code appeared in 3 to 4 seconds both ways, 5 of 5 each.
- Public EmerAPI lookup of `worm:user:ness:master01`.
- Speed on a two-core machine: about 6 to 10 ms more per iframe and under 1 ms more per request.

## Still open

- Workers loaded from an address, shared workers and service workers show the real time zone and hardware.
- Ordinary requests carry the browser's real language and system. Setting Brave to English (United States) makes the language agree. On Linux and macOS the system does not agree with the Windows shown.
- Style sheets can measure the real screen and pixel ratio.
- A determined site can tell that something is protecting the user.
- Not run: Windows beyond the check above, live YouTube playback (it refuses this server), a Suite reached over the live Skywire mesh, publishing on the public Emercoin chain, Firefox for Android.
