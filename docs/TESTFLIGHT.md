# Tavue 1.3.1 release and TestFlight handoff

| Channel | What this guide covers |
| --- | --- |
| iOS 1.3.1 | Build 93 in TestFlight includes clearer offline language download states. An App Store review submission is a separate action; confirm its build, review status and release mode in App Store Connect. |
| iOS public | Use the [App Store listing](https://apps.apple.com/gb/app/tavue-visual-menu/id6779275590) to verify availability; a build in TestFlight or review is not live. |
| Android 1.3.1 | Version code 8 was submitted to the Alpha closed test. Verify availability in Play Console before announcing it. This is not Android production. |
| Web | Separate Expo export at `/try/`; don't infer native feature availability from the web build. |

## Build and upload

Use the correct iOS release checkout, an approved signed build environment and
matching production service configuration. The default branch is not the
1.3.1 iOS release source. The release checkout uses the
`duo-131-rewards` EAS build profile and `production` submission profile.
Build locally with Xcode on macOS when selected for this release, then submit
the exact IPA, not the most recent build by inference:

```bash
eas build --platform ios --profile duo-131-rewards --local --non-interactive --output ./Tavue.ipa
eas submit --platform ios --profile production --non-interactive --path ./Tavue.ipa
```

Check the signed app and embedded App Clip marketing/build numbers before
upload. Verify production service selection, device launch and the intended
TestFlight groups after processing. Confirm release mode separately for an
App Store review. Do not publish reviewer usernames, passwords, tokens or
deployment credentials.

## What to test

1. Upgrade from an earlier build and keep receipt of an existing menu, order and
   preference changes. Smoke-test a fresh install separately.
2. As a guest, scan a real multi-page menu in another language. Confirm all pages
   appear; check original names, prices, Show Server and that images do not block
   reading the translation.
3. Open a saved menu, switch to a new language without rescanning, then switch
   back. Confirm the cart, prices, and original Show Server labels stay intact.
4. Under Settings → Offline languages, check that downloaded languages and
   available downloads are visibly distinct. Start a download and check its
   progress/completion; then test the downloaded pair without connectivity.
5. Test Apple, Google and email sign-in, password login/recovery, Profile edits
   and the account deletion entry point. Check that guest standard scans still
   work and signed-in Fast Scan allowance does not block standard scans.
6. Verify a real dish-photo contribution requires sign-in and remains pending
   until moderation. Check reward credit after approval using an authorized
   test account; never test with another user's data.
7. Check dark and light appearance, narrow/expanded iPhone Duo navigation, and
   right-side controls where supported. Test non-English labels and larger text.
8. For Android Alpha, verify upgrade, branding, camera/gallery permissions, scan,
   order and sign-in on Android itself. Do not assume native iOS offline
   translation is available on Android.
