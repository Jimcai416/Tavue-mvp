<div align="center">
  <img src="./assets/brand/tavue-play-icon.png" alt="Tavue app icon" width="128" />
  <h1>Tavue</h1>
  <p>Point Tavue at any restaurant menu. See every dish in your language.</p>
  <p><strong>Menu translation, visual dish guides and a simpler way to order</strong></p>
</div>

Tavue turns a photo of a restaurant menu into a clear, visual guide. It
translates and organises the menu, explains unfamiliar dishes, shows dietary
and allergen guidance, converts prices and helps the user build an order to
show the server.

`scan → choose → show server → remember the order → add real dish photos`

[App Store](https://apps.apple.com/gb/app/tavue-visual-menu/id6779275590) · [Android closed-test opt-in](https://play.google.com/apps/testing/com.playbook.dishlens)

## 1.3.1 test release

Android Alpha and iOS TestFlight are separate releases. The Android test build uses email sign-in; iOS-only capabilities such as the App Clip and downloaded iPhone translation packages are not included. Guests can continue to scan normally. On supported builds, signed-in users get three daily Fast Scans, and each approved dish photo can add one extra, up to five per order. The app does not charge for scan packages in this release.

## Current product

- One Expo / React Native product for iOS, Android and mobile Web
- Zero-install Web flow with mobile camera/photo upload and single-page deployment
- Camera and photo-library menu scanning
- Claude-powered OCR, translation and menu structuring
- Tavue App Clip for scanning a printed menu and viewing translations and dish illustrations
- On iOS, scans reuse approved reference photos and cached illustrations. Gemini
  fills in eligible missing images as they are generated. AI illustrations are
  labelled, and entries such as “Soup of the Day” can stay without an image.
- Menu sections, dietary filters and compact visual dish cards
- Dish explanations, ingredients, prices and ordering advice
- Allergen and dietary guidance with a visible confirmation warning
- Persistent display-currency selection with approximate converted prices
- Order builder with a converted total and a full-screen server handoff mode
- Server view prioritising quantity, original dish name, printed section and price
- Local Order History created automatically when the server handoff is opened
- User-controlled Order History deletion, including associated local dish-photo drafts
- Scan / History / Profile navigation, with optional account sign-in on supported builds
- Restaurant confirmation and one real-photo contribution slot per ordered dish
- Private moderation and an extra Fast Scan per approved dish photo on reward-enabled builds
- Nine interface languages
- Local history for up to 250 menus on mobile and ten on Web
- Liquid Glass navigation on supported iOS versions, with BlurView fallbacks

The paywall prototype remains in the repository for future development, but it
is not reachable and does not limit the beta.

Dish-photo drafts stay on the device. On reward-enabled builds, signed-in users can explicitly submit a real dish photo for private review. Submission is optional; approval does not publish the photo.

## Privacy and safeguards

- Privacy-safe, first-party product analytics through Cloudflare Analytics Engine
- Sentry crash monitoring with PII, screenshots and menu content disabled
- Per-install burst protection and configurable daily scan limits
- Explicit consent before a menu image is sent for AI processing
- Gemini receives dish names and food details for illustrations. The menu photo
  goes to Anthropic for recognition and translation.
- Hosted privacy policy, support and health endpoints
- Android microphone permission explicitly blocked

No menu photos, menu text, dish names, search terms or personal identity are
sent to the analytics endpoint.

## Run locally

Requirements: Node.js 20+, npm and Expo Go or an iOS/Android development
environment.

```bash
npm ci
npx expo start --clear
```

Run the instant Web experience locally or export its static production build:

```bash
npm run web
npm run export:web
```

The production-ready single-page bundle is written to `dist/`. Deploy that
directory to any static host; all scanning continues to use the existing
Cloudflare Worker.

The app currently points to the deployed Worker URL in `src/lib/api.ts`.
Optional client environment variables are documented in `.env.example`.

## Deploy the Worker

```bash
cd worker
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler deploy
```

Optional image-search secrets:

```bash
npx wrangler secret put BRAVE_API_KEY
# or
npx wrangler secret put GOOGLE_CSE_KEY
npx wrangler secret put GOOGLE_CSE_CX
```

The scan API requires an anonymous client ID and limits each installation to six
scan attempts per minute. When a daily limit is configured, counters use
`SCAN_LIMITS` or the existing `FEEDBACK` KV namespace with isolated `scan:` keys.

The iOS 1.1 release build and App Clip use the separate dish illustration Worker
configured in `worker/wrangler.gemini-preview.jsonc`. It calls the existing scan
API for translation, queues missing illustrations under a monthly generation
limit, and stores new Gemini images in Cloudflare R2. The Gemini API key stays
in the Worker’s secrets.

Worker endpoints:

- `POST /scan` — scan and structure a menu
- `POST /events` — strict, content-free beta event allowlist
- `POST /feedback` — beta feedback collection
- `GET /health` — deployment health and release version
- `GET /privacy` — privacy policy
- `GET /support` — support page

See `worker/analytics.sql` for the core beta queries.

## Project structure

```text
App.tsx
assets/
  tavue-icon.png
  tavue-splash.png
  tavue-adaptive-foreground.png
  tavue-adaptive-monochrome.png
src/
  screens/
    ScanScreen.tsx
    ResultsScreen.tsx
    PaywallScreen.tsx       # future feature; not in beta navigation
  components/
    DishCard.tsx
    DishDetailSheet.tsx
    GlassSurface.tsx
    OrderCart.tsx
    OrderSheet.tsx
  lib/
    analytics.ts
    api.ts
    currency.ts
    history.ts
    identity.ts
    monitoring.ts
    privacy.ts
worker/
  src/index.js
  src/gemini-preview.ts
  analytics.sql
  wrangler.toml
  wrangler.gemini-preview.jsonc
targets/
  clip/                     # native SwiftUI App Clip
docs/
  APP-STORE-PRIVACY.md
  PRIVACY-POLICY.md
  TESTFLIGHT.md
```

## Release handoff

- Brand rules and migration record: [`docs/BRAND.md`](docs/BRAND.md)
- TestFlight and EAS instructions: [`docs/TESTFLIGHT.md`](docs/TESTFLIGHT.md)
- App Store privacy answers: [`docs/APP-STORE-PRIVACY.md`](docs/APP-STORE-PRIVACY.md)
- Privacy policy source: [`docs/PRIVACY-POLICY.md`](docs/PRIVACY-POLICY.md)
