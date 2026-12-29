# PrivateNESS 0.23.3 quality report

29 December 2026. Desktop, Manifest V3. 0.23.2 plus covered workers and worklets. 0.23.2 was 0.23.1 plus these changes: every new frame and pop-up is prepared before the page's next line, also when it changes pages; requests with a body wait for the rules without a time limit; nothing is said in a frame that a page may have changed; a lost page script is noticed and put back.

**Verdict.** Ready to use from a separate browser profile. 20 of 21 tests pass in Chromium 159 on Linux, against Emercoin Core 0.8.6 and the real NESS Suite. The YouTube playback test could not run: YouTube asks this server to sign in, with or without the extension. Not submitted to a store.

## Checked for 0.23.3

- `tests/worker-doors-verification.js`: 17 ways to start a worker or sound worklet show the presented values, a service worker is refused. The same on a site with a strict policy; on one that forbids prepared workers none starts. 15 attempts to get past it by changing the browser's own functions fail. A worker's script notices no difference in 38 comparisons. Chromium 159 and Brave 159 on Linux.
- 18 web apps, start page only, with 0.23.2 and 0.23.3: all load the same. Element, Squoosh, Telegram and VS Code report that their service worker was refused; VS Code also lacks one of three workers. Work behind a login was not tried.
- Speed: a worker answers about 6 ms later.

## Checked for 0.23.2

- `tests/frame-doors-verification.js`: 22 windows reached by element, number and name, and 10,230 tries with every method and setter the browser has. 34 of them can insert a frame; 33 show the presented values, one cannot be covered (see Still open). The same after a real restart of the browser.
- `tests/next-page-verification.js`: frames and pop-ups looked at without pause, in nine ways, while they go on to a slow next page. No real value, also after a real restart.
- `tests/lost-script-verification.js`: the script is taken away; it is put back and the page loaded once more. Pages without scripts and excepted pages are left alone.
- An eavesdropper in the frames got no answer.
- `tests/late-rules-verification.js`: the rules arrive after 4.5 seconds, after two failures. No request body and no WebSocket text leaves before that, in the page and in a frame.
- 15 public sites with and without the extension: 11 load the same, 4 refuse this server either way. No new errors.
- Speed: about 2 ms more per frame with an address than 0.23.1, and up to 3 µs more per inserted element.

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

- Service workers are refused, and those installed before stay. See README, Limits.
- Ordinary requests carry the browser's real language and system. Setting Brave to English (United States) makes the language agree. On Linux and macOS the system does not agree with the Windows shown.
- A pop-up of the page's own site can be used to ask how one address would be treated.
- A frame that comes back from another site shows the real values until the first text of its page arrives.
- A frame inserted through `select.options[0] = …` shows the real values until the page's script pauses.
- Style sheets can measure the real screen and pixel ratio.
- A determined site can tell that something is protecting the user.
- Not run: Windows beyond the check above, live YouTube playback (it refuses this server), a Suite reached over the live Skywire mesh, publishing on the public Emercoin chain, Firefox for Android.
