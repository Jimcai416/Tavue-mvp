# Tavue 1.3.1 architecture

This map describes the **iOS 1.3.1 release implementation**. The GitHub default
branch is an older source snapshot and does not contain every file below.
Android closed-test and web builds share the client foundation but do not have
iOS feature parity. The SwiftUI App Clip is a separate, reduced experience.

## Product tree

```text
Tavue
├── Scan / upload menu
│   ├── Standard scan (guest or signed in)
│   └── Fast Scan (eligible signed-in accounts)
├── Menu results
│   ├── Translated sections, dishes and prices
│   ├── Filters, dietary context and dish details
│   └── Reference photos / labelled AI illustrations
├── Your Order
│   ├── Select dishes and quantities
│   ├── Show Server: original names and quantities
│   └── Order History and optional real dish-photo contribution
├── Scan History
│   └── Reopen menu → Filter → Menu language (supported iOS builds)
└── Profile / Settings
    ├── Appearance, language, currency and dietary preferences
    ├── Offline language pair downloads (supported iOS builds)
    └── Optional sign-in, profile and account controls
```

## Code map

| Responsibility | Release-checkout entry points |
| --- | --- |
| App bootstrap and navigation | `index.js` → `App.tsx` → `src/components/RootNavigation.tsx` / `RootNavigation.ios.tsx` |
| Capture and results | `src/screens/ScanScreen.tsx`, `ResultsScreen.tsx`; `src/components/DishCard.tsx`, `DishDetailSheet.tsx` |
| Order, handoff and history | `src/components/OrderSheet.tsx`, `src/screens/OrderHistoryScreen.tsx`; `src/lib/orders.ts`, `history.ts` |
| Scan and translation client | `src/lib/api.ts`, `savedMenuLanguage.ts`, `installedMenuTranslation.ts`; native iOS OCR and translation modules |
| Account and settings | `src/screens/ProfileScreen.tsx`, `src/components/SettingsPane.tsx`, `src/lib/accountAuth.ts` |
| Scan and retranslation services | `worker/src/index.js`, `worker/src/menu-translation-production.mjs` |
| Illustrations and contributions | `worker/src/gemini-preview.ts`, `worker/src/photo-review/`, `src/lib/photoRewards.ts` |
| Other entry points | Expo web export (`/try/`); SwiftUI App Clip (`targets/clip/`) |

## Request and data lifecycle

- **Scan:** the Expo/React Native client sends scan input to Cloudflare. The
  standard scan service uses Claude to extract and structure the menu. Native
  iOS text extraction assists eligible fast scans but does not replace all
  scanning. Fast Scan entitlement and quota are checked server-side.
- **Menu first, media second:** structured results can render before images.
  The image pipeline can reuse approved reference photos or existing cache,
  then generate a labelled Gemini illustration where appropriate. Cloudflare R2
  stores images separately from the core scan response.
- **Change a saved menu's language:** cached translations can be reused. New
  translations on supported iOS builds use an available local translation pair
  or a separate Cloudflare translation service. That service receives existing
  dish/section text rather than the original menu photo. It does not turn a new
  photo scan into an offline operation. Keep original menu names, prices and
  order quantities intact for Show Server.
- **Local versus cloud:** recent menus and orders use local app storage.
  Optional accounts use Supabase Auth and protected profile records for
  supported account fields and preferences. Signing in is not a promise that
  Scan History and Order History sync across devices.
- **Real dish photos:** sign-in is required at submission. Files and review
  records are held by the moderation service (R2 and D1); submissions do not
  immediately become public. Reward eligibility is determined after review.
- **Operator boundary:** deployment credentials, moderation access and reviewer
  credentials are not part of this public guide. Tavue 2.0 lists and social
  sharing are outside this release map.
