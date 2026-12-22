# Verification

`node qa/run-local.cjs "<browser name>"` runs every test and records the outcome in `qa/results.json`. The needs are listed at the top of that file: a real Brave or Chromium, a real `emercoind`, and the real `ness-suite` folder. There is no stand-in for any of them. Emercoin Core runs on its own private chain, so no public coins are used.

The live YouTube test runs only when PRIVATENESS_YOUTUBE is set, because YouTube refuses many servers.

`python qa/package.py` checks the runtime files and packs them into `build/`. The report is in QA.md.
