# PrivateNESS store review notes

Updated 22 December 2026. Internal draft for 0.23.0. No submission has been made.

## Listing draft

**PrivateNESS**

Quiet, configurable privacy protection for everyday browsing.

Choose a protection level, review local activity when you need it, and apply specific rules to known tracking addresses. Compare supported request changes in your browser. Logging starts off. You can clear the record or pause protection at any time.

Open PrivateNESS from the toolbar to adjust protection. If a site stops working, pause protection and reload it. The Deletion desk helps you prepare requests for collectors. You decide when to share them.

**Purpose**  
Help people control tracking information their browser shares with websites.

Primary language is English. Category, regions, visibility and publisher identity await the publisher’s decision.

## Permissions

| Permission | Reason |
|---|---|
| declarativeNetRequest | Remove selected tracking parameters, block requests and apply user-defined exceptions and headers. |
| declarativeNetRequestFeedback | Support local rule diagnostics in unpacked development builds. Review its inclusion before store distribution. |
| storage | Save choices and optional local diagnostics. Session storage holds comparisons and short-lived publication plans. |
| tabs | Reach open tabs with change notifications, distinguish per-tab activity and open the requested page. |
| browsingData | Clear explicitly selected browser data after confirmation. |
| scripting | Register the bundled page script so that it runs before a page's own code, and leave excepted sites out. |
| <all_urls> | Support browsing protection across sites, user-supplied endpoints, optional Suite status checks and user-initiated WORM lookups. |

## Privacy and data use

Review PRIVACY.md and privacy.html before submission. No developer analytics service. Page protections can modify what third-party sites receive. Opt-in previews may contain sensitive information. Optional Suite, Skywire and Emercoin features communicate with chosen destinations. WORM publication makes the reviewed record public. The publisher must verify the dashboard disclosures, published policy URL, support contact and scope of the optional features.

## Assets and review

The 128 px icon is ness128x128.png. The source review folder includes a fresh 1280 × 800 screenshot of the default screen. Earlier promotional images have not been validated for this release. No submission or approval history was established.

## Version history

0.23.0 runs protection before page code in every frame and keeps all settings out of the page. It includes the 0.22.2 RC1 work: restored logging controls, safer data clearing, exact Benji matching, Suite confirmation and wallet review safeguards. See QA.md for tests and remaining issues.
