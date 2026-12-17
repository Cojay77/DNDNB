import admin from 'firebase-admin';

const DEFAULT_DATABASE_URL =
  'https://dispo-des-bros-default-rtdb.europe-west1.firebasedatabase.app';

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

export function initFirebaseAdmin() {
  if (admin.apps.length > 0) {
    return {
      db: admin.database(),
      messaging: admin.messaging(),
    };
  }

  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!rawJson) {
    throw new Error(
      'Missing FIREBASE_SERVICE_ACCOUNT environment variable (JSON service account).'
    );
  }

  const credential = admin.credential.cert(JSON.parse(rawJson));
  const databaseURL = process.env.FIREBASE_DATABASE_URL || DEFAULT_DATABASE_URL;

  admin.initializeApp({ credential, databaseURL });
  return {
    app: admin.app(),
    db: admin.database(),
    messaging: admin.messaging(),
  };
}

/**
 * Cleanly closes Firebase Admin SDK connections (RTDB keep-alive sockets)
 * so Node.js exits immediately when the script finishes.
 */
export async function closeFirebaseAdmin(app) {
  if (app) {
    await app.delete();
  }
}

/**
 * Sends a Web Push data notification to a user's registered devices and prunes
 * any expired/unregistered tokens from `webTokens/<uid>`.
 */
export async function sendToUserDevices(
  db,
  messaging,
  uid,
  tokenEntries,
  { title, body, url = '/', tag = 'dndnb-notification' }
) {
  if (!tokenEntries || tokenEntries.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  let sent = 0;
  let failed = 0;
  let pruned = 0;

  // FCM sendEachForMulticast accepts up to 500 tokens per call
  for (let i = 0; i < tokenEntries.length; i += 500) {
    const chunk = tokenEntries.slice(i, i + 500);
    const response = await messaging.sendEachForMulticast({
      tokens: chunk.map((entry) => entry.token),
      data: {
        title: String(title),
        body: String(body),
        url: String(url),
        tag: String(tag),
      },
      webpush: {
        headers: {
          Urgency: 'high',
          TTL: '86400',
        },
      },
    });

    for (let idx = 0; idx < response.responses.length; idx++) {
      const res = response.responses[idx];
      const entry = chunk[idx];

      if (res.success) {
        sent += 1;
        continue;
      }

      failed += 1;
      const code = res.error?.code || 'unknown';
      const msg = res.error?.message || '';
      console.warn(
        `[FCM] Failed for uid=${uid} key=${entry.key ?? 'legacy'}: ${code}${msg ? ` (${msg})` : ''}`
      );

      if (INVALID_TOKEN_CODES.has(code)) {
        const refPath = entry.key
          ? `webTokens/${uid}/${entry.key}`
          : `webTokens/${uid}`;
        await db.ref(refPath).remove();
        pruned += 1;
        console.log(`[FCM] Pruned stale token at ${refPath}`);
      }
    }
  }

  return { sent, failed, pruned };
}
