# D&D&B Notifications (GitHub Actions + Firebase Web Push)

Push notifications for the Android Chrome PWA and iOS Safari Home Screen PWA are sent via Firebase Cloud Messaging (FCM) using GitHub Actions in this repository (no Firebase Blaze billing required).

## Required GitHub Secret

Add one repository secret in **GitHub → Settings → Secrets and variables → Actions**:

- `FIREBASE_SERVICE_ACCOUNT`: Full JSON contents of a Firebase Admin SDK service account key (**Firebase Console → Project Settings → Service accounts → Generate new private key**).

> Make sure `VAPID_KEY` is also configured for the web deploy workflow (`.github/workflows/deploy.yml`).

## Workflows

1. **Weekly Session Reminder** (`.github/workflows/weekly-reminder.yml`)
   - Runs automatically every Monday at `09:00 UTC` (`10:00 CET` / `11:00 CEST`), and can be triggered manually via **Actions → Weekly Session Reminder → Run workflow**.
   - Reads upcoming non-cancelled sessions from RTDB `sessions/` and tokens from `webTokens/`.
   - Sends a weekly summary to players who already responded, and a targeted nudge to players with unanswered upcoming sessions.
   - Automatically prunes invalid/unregistered tokens from `webTokens/`.

2. **Custom Notification** (`.github/workflows/send-notification.yml`)
   - Runs via **Actions → Send Custom Notification → Run workflow** (either with explicit `title`/`message` inputs, or leaving them blank to flush a pending `customNotification` queued from the Admin screen), and checks every 30 minutes for pending RTDB `customNotification` entries where `sentAt` is unset.
