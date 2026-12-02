# #315: scroll the pad's Cross into view before tapping it

`web/test/menu-panel-browser.test.js`, "Back and Close press Triangle; the
classic pad still works", read Cross's bounding box and tapped there without
scrolling. It passed only because the main-menu panel overflows the iPhone 14
Pro viewport, so tapping Back scrolled the page and brought Cross on screen.

Change: `scrollIntoViewIfNeeded()` on Cross before reading its box. The presses
and masks asserted are unchanged (Triangle, 0, Triangle, 0; then Cross 1, 0).

## Evidence (2026-12-02, Chromium only; WebKit is not installed in the agent container, CI runs both)
- `WEB_BROWSERS=chromium WEB_REQUIRE_BROWSERS=1 node --test web/test/menu-panel-browser.test.js`: 7/7 pass.
- The same with `WEB_LABS=menu-theme node --import ./web/test/with-labs.mjs ...`: 7/7 pass.
- Short panel, one-off (scratch copy of the suite, not committed, that hides
  the ten command rows with an injected style so the panel fits the viewport):
  - old test: fails with "timed out waiting for cross press" (the failure #315 describes);
  - new test: passes, with `menu-theme` off and on.
