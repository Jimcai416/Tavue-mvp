# App Store privacy verification · Tavue 1.3.1

The current declaration is maintained in App Store Connect and must be checked
against the exact release configuration. The old 0.9.0 beta worksheet is not
a declaration for 1.3.1: Profile can now use an optional cloud account and
real dish-photo contributions can be submitted for review.

Use the [published 1.3.1 privacy notice](https://tavue-fast-scan-photos.jimcai416.workers.dev/privacy)
and the signed release implementation when checking disclosures. Review:

- Sign-in identifiers and contact/profile fields, including whether they are
  linked to the user and when optional fields are collected.
- Menu photos used for scans, saved menu text sent for retranslation, profile
  avatars, and separately consented real dish-photo uploads. Check each
  collection purpose independently; do not describe them all as local drafts.
- Install identifiers, feature-interaction events, and diagnostics as configured
  in the shipping build. Check actual tracking behavior separately from
  first-party analytics.
- In-app account deletion, guest core scanning, dietary safety warnings and
  legitimate access to gated features during review.

Do not use this guide to guess App Store answers or replace the live privacy
policy. No reviewer credentials or personally identifiable test records belong
in this repository.
