# Resumable menu scans for iOS 2.0.1

## What changes

A new native scan has a random session identifier. The client records its route and account before sending the image. Fast scans use a coordinator per authenticated account, while standard scans use a separate coordinator per installation. An admitted job holds the inference independently of the stream. The scanner can publish provisional rows while only the final validated menu can be stored. Ordinary account quotas and rewards still use the account state service. The owner bypasses daily limits while using the same single-job check.

The original upload stays open when switching apps. On return the client queries GET /scan/status with X-Tavue-Session on the original route, checking account identity and photo consent again. It can take the first valid final response. After a process restart it restores a task from the queue, saves the completed menu under the same local ID, and offers to open it. A cancelled client stops listening and deletes its pending task. An already accepted server request may finish and consume the original allowance.

| Response | Meaning |
| --- | --- |
| 200 | Final menu |
| 202 | Still running |
| 404 | Unknown task, possibly still uploading |
| 409 on upload | The task is already running |
| 410 | Expired |
| 422 | Terminal failure |

A running task expires after five minutes. Completed text is retrievable for 15 minutes after completion. An alarm clears the result and keeps a deduplication marker until 48 hours after admission. No image or access token goes into the job table. Compressed pages on the device are removed with the queue entry. If iOS kills the app before the server admits the request, recovery may report an unknown scan. Legacy entries without a recorded route can use the previous upload path. Explicitly scanning the same photo again creates a fresh job. Splitting two pages, correcting invalid model output and switching to standard after a quota denial are separate from retrying an accepted job.

The widget uses local ActivityKit updates during execution. The timer renders on the system surface. Counts update on the first dish and every five dishes while the app is running. Suspended apps cannot guarantee a fresh count. The stale state asks the user to open Tavue. No APNs credentials, names, prices or photos are sent to the activity. The activity is optional and the scan works without it.

## Deployment and rollback

1. Compare current settings against the templates before applying changes. Preserve production secrets, rewards flags, limits, SQLite migrations and bindings. Both new coordinators use the 2026-12-09 compatibility date. First verify the new class names and migration tags against deployment history in an isolated environment.
2. Deploy the standard scanner with STANDARD_JOBS and the account scanner with SCAN_COORDINATOR. Keep the existing account state service. Confirm model access with a controlled fixture. The fast template sets MODEL to claude-haiku-5-5 with low effort. For a baseline or rollback set MODEL to claude-haiku-4-5-20251001. An access denial (403 or 404) on 5.5 uses the baseline. The standard model default stays unchanged.
3. Deploy the shared PhotoQueue code before the fast photo proxy. The proxy can return an alias while waiting for the queue. Test both the alias status route and the client-bound priority check. Keep previous status endpoints available to clients with active jobs during a rollback.
4. Build on a signing-enabled Mac with Node 24 and Xcode. The command npm run ios:internal -- BUILD_NUMBER needs an unused numeric build. Verify the bundle com.playbook.dishlens.scanactivity and App Clip signing. Check matching versions on all three targets. The script exports a TestFlight-only archive and performs no upload.
5. Compare the same image, language, route, page count and cache state for both model IDs. Check the actual model line, first preview, first translation, first and last dish, final latency, printed prices, add-ons, dietary evidence and omissions. Test ordinary, bonus, unlimited and guest accounts with photos on and off. Background after the first row, drop the connection before save, cold launch, switch accounts, cancel, resume after expiry, and confirm one history entry. Check the Lock Screen and Dynamic Island with Live Activities enabled and disabled. Record device measurements separately from offline fixtures.

Run npm run check:menu for offline regression tests. Tests use SQLite and stubbed inference. No deployment, signing, paid inference, APNs or device checks occur in that suite.
