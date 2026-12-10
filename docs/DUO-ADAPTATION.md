# iPhone Duo adaptation

This guide covers device verification for **1.3.1**. The earlier migration from
Expo 54 to Expo 58 / React Native 0.88 added the scene lifecycle needed for
the native adaptive layout; that migration's original test profile is not the
1.3.1 release profile. See the [current build handoff](TESTFLIGHT.md).

## Device checks

- Launch folded and expanded, and transition between both while a scan is in
  flight. Preserve the active menu, filter and order; don't launch another scan.
- Compare a newly scanned menu with a history menu. On expanded Duo, verify
  intended filters and back controls appear in the right-hand action area
  without duplicates; verify normal iPhone placement stays intact.
- Open Settings from Profile and move between Profile subsections. Verify
  access to Offline languages, distinction between selected and downloaded,
  and appropriate back placement on the expanded device.
- Try the drawer and dish-detail sheet by touch, including an interrupted drag,
  scrolling long content and dismissing from the top. Confirm controls still
  work near the system status area and on short windows.
- Check Show Server, order editing and history in both orientations, light/dark
  appearance and large text in English and Chinese.
- Run regression checks on normal iPhones, Android and web. Similar window
  widths alone do not establish hinge-aware behavior or iOS feature parity.
