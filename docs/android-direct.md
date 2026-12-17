# Tavue Android downloads

The official [installation page](https://tavuelabs.com/android) and [APK](https://tavuelabs.com/Tavue.apk) are served by the Tavue Labs website. A fixed URL keeps existing QR codes useful across releases.

## Build

Use Expo Build from GitHub on the reviewed commit, choose Android and Production, and leave store submission off. The standard channel is `android-direct`. It expects the production Supabase **publishable** client key in the Expo production environment. The `android-direct-guest` profile is the standard guest scanner with the photo consent flow. It does not include sign-in or account features. Both produce a release APK using remote version numbers and the existing Android keystore.

## Select a release

On the release/android-website branch, update release/android.json with the EAS .apk artifact URL, version, integer versionCode and channel (guest or accounts). Select only a finished production-signed APK. Keep the EAS artifact URL out of the landing page because it expires.

The website publication workflow runs only on a release descriptor change on that branch. It checks the package, exact version and build number, signing certificate, debug status and installer permission. It publishes a versioned GitHub Release with Tavue.apk and latest.json. Ordinary pushes, pull requests, iOS and Play builds do not publish Android releases.

The site fetches the latest manifest and streams the versioned asset through its own origin. Verify the SHA-256 of the full site download against latest.json, test a clean install and an in-place upgrade, and check a standard scan on the intended networks. For a rollback publish the last known-good source with a higher versionCode. Never replace a released file or change the keystore silently.

## Compatibility

Website builds only offer newer builds signed by the installed signer. A Google Play installation may use a separate Play App Signing certificate. Retain the existing installation if a signature conflict appears. Android handles installation and consent. Tavue does not request permission to install other apps.
