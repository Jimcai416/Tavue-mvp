# iOS 1.3.1 (Build 93) source snapshot

This branch captures the iOS release source with the App Clip, offline language
download indicators, and saved-menu translation. It preserves the release
profile name `duo-131-rewards` and its explicit 1.3.1 version. It does not
include a signed build, submit credentials, or staging deployment profiles.

Use the Tavue team's EAS environment for the production Supabase URL, its
publishable client key, and the production URL guard. Provide the corresponding
public client variables in your authorized build environment before a production
build; see `app.config.js` and `.env.example`. Signing and the remote build
number are configured separately. Never put a service role key or signing
credential in the client.

TypeScript and the offline translation, saved-menu translation, image queue,
account profile, production-account safeguards and dietary tests were run on
this source snapshot. It was not re-signed or re-submitted.
