<div align="center">
  <img src="./assets/brand/tavue-icon-tile.png" alt="Tavue app icon" width="128" />
  <h1>Tavue</h1>
  <p>Scan a restaurant menu, understand the dishes, and show your order to the server.</p>
  <p><strong>Product and architecture guide · 1.3.1</strong></p>
</div>

## Try Tavue

- [iOS App Store](https://apps.apple.com/gb/app/tavue-visual-menu/id6779275590)
- [Tavue website](https://tavue.tavuelabs.com/) · [Web app](https://tavue.tavuelabs.com/try/)
- [Android closed-test opt-in](https://play.google.com/apps/testing/com.playbook.dishlens) (eligible testers only; not a production listing)

This public branch is a source snapshot of iOS 1.3.1 Build 93. It is not a
statement of App Store availability, and it does not update the Android or web
deployments. See the [source snapshot notes](docs/IOS-1.3.1-BUILD-93.md) for build
configuration and what was intentionally left out.

## What Tavue does

1. **Scan:** take or choose a menu photo. No account is required for standard scans.
2. **Understand:** browse the translated menu, prices and dish details. Reference
   photos and labelled AI illustrations appear separately from the menu results.
   Always confirm ingredients and allergens with restaurant staff.
3. **Order:** build an order and use **Show Server** to display original dish
   names and quantities.
4. **Return:** reopen saved menus and previous orders. On supported 1.3.1 iOS
   builds, change a saved menu's language without rescanning. Supported offline
   language pairs can be downloaded in Settings.
5. **Optional account:** sign in for Profile and supported cloud-backed settings
   and rewards. Verified accounts can get a daily Fast Scan allowance, and
   eligible approved dish contributions can earn a bonus Fast Scan. Guests can
   still use regular scanning.

## Project guide

- [Product tree, code map and data flow](docs/ARCHITECTURE.md)
- [TestFlight and release verification](docs/TESTFLIGHT.md)
- [iPhone Duo adaptation](docs/DUO-ADAPTATION.md)
- [Brand and migration record](docs/BRAND.md)
- [Privacy notice and historical beta policy](docs/PRIVACY-POLICY.md)
- [App Store privacy verification](docs/APP-STORE-PRIVACY.md)
- [Reference photo attribution](assets/dishes/CREDITS.md)

## Run the checked-out source

Use Node.js 20+ and npm, then run:

```bash
npm ci
npx expo start --clear
npm run web
npm run export:web
```

The last command exports the web client to `dist/`. These commands run the
checked-out revision, not necessarily the current store build. Native
sign-in, App Clip, and platform translation features require a native build
with the appropriate service configuration; Expo Go is not a substitute
for release validation. Client configuration examples live in
[.env.example](.env.example). Never place server credentials in client settings.
