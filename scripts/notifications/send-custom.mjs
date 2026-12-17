import {
  closeFirebaseAdmin,
  initFirebaseAdmin,
  sendToUserDevices,
} from './lib/firebase.mjs';
import { extractUserTokens } from './lib/sessions.mjs';

async function main() {
  const { app, db, messaging } = initFirebaseAdmin();

  try {
    const manualTitle = (process.env.CUSTOM_TITLE || '').trim();
    const manualBody = (process.env.CUSTOM_BODY || '').trim();

    let title = manualTitle;
    let body = manualBody;
    let fromRtdb = false;

    if (!title || !body) {
      const snap = await db.ref('customNotification').get();
      if (!snap.exists()) {
        console.log('Aucune notification personnalisée en attente.');
        return;
      }

      const data = snap.val() || {};
      if (data.sentAt) {
        console.log(`Notification déjà envoyée le ${data.sentAt}.`);
        return;
      }

      title = String(data.title || '').trim();
      body = String(data.message || '').trim();
      fromRtdb = true;
    }

    if (!title || !body) {
      console.log('Titre ou message vide — envoi annulé.');
      return;
    }

    const tokensSnap = await db.ref('webTokens').get();
    const tokensByUid = tokensSnap.val();
    if (!tokensByUid || typeof tokensByUid !== 'object') {
      console.log('Aucun token enregistré dans webTokens.');
      return;
    }

    let totalSent = 0;
    let totalFailed = 0;
    let totalPruned = 0;

    for (const [uid, rawNode] of Object.entries(tokensByUid)) {
      const entries = extractUserTokens(rawNode);
      if (entries.length === 0) continue;

      const stats = await sendToUserDevices(db, messaging, uid, entries, {
        title,
        body,
        url: '/',
        tag: 'dndnb-custom-notification',
      });

      totalSent += stats.sent;
      totalFailed += stats.failed;
      totalPruned += stats.pruned;
    }

    if (fromRtdb) {
      await db.ref('customNotification/sentAt').set(new Date().toISOString());
    }

    console.log(
      `Notification personnalisée terminée : ${totalSent} envoyé(s), ${totalFailed} échec(s), ${totalPruned} token(s) obsolète(s) supprimé(s).`
    );
  } finally {
    await closeFirebaseAdmin(app);
  }
}

main().catch((err) => {
  console.error('❌ Erreur notification personnalisée :', err);
  process.exit(1);
});
