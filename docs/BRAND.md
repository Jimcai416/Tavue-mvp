# TAVUE brand and migration record

Release guide: **1.3.1** · Original naming decision: **2 August 2026**

## Brand

- Brand styling: **TAVUE**
- Product display name: **Tavue**
- Pronunciation: **Tah-view**
- Working line: **See it. Know it. Order it.**
- Meaning: `TA` suggests table / taste; `VUE` suggests seeing and
  understanding.
- Backup name: **CAIDAN**
- **THIS ONE** remains a reserved marketing idea and must not appear in the
  server-facing flow in this release.

Tavue replaces Carte before public launch because a highly similar
menu-scanning product adopted the previous name. Existing store identities are
preserved so TestFlight and Google Play users receive an update rather than a
separate app:

- Expo slug: `dishlens`
- iOS bundle ID: `com.playbook.dishlens`
- Android package: `com.playbook.dishlens`
- EAS project ID: `859efdc3-4c16-448c-9e6a-fe98349513c5`

These are technical identifiers, not public branding.

The existing Sentry organisation slug `carte-lab` is also retained in Expo's
upload configuration. The 0.8.0 migration used the label `Tavue@0.8.0`. Check release labels against the actual build; changing the organisation slug is a separate Sentry migration.

## Logo

Two terracotta menu leaves frame a T in the negative space. The app icon
pairs the symbol with a rounded Warm Paper tile. In the app and on the web,
the tile sits beside the Tavue display type.

Logo colours:

- Warm Paper: `#FDF7EB`
- Terracotta: `#A0361E`
- Light Terracotta: `#C96B35`
- Terracotta Overlap: `#82230B`
- Ink: `#2E1308`

Editable SVG masters and the icon tile PNG live in `assets/brand/`. The Expo
launcher, splash, adaptive Android layers, and favicon are mapped in
`app.json`. The App Clip uses the same launcher icon and includes the icon
tile in its asset catalog.

## Upgrade compatibility

Version 0.8.0 writes new `tavue.*` storage keys while copying forward values
from earlier beta keys. Do not remove the legacy read paths until all active
beta builds have been retired. The Worker accepts `x-tavue-client` and the old
header during the same transition. Analytics dataset and deployed Worker URL
remain stable to preserve operational continuity.
