import {
  closeFirebaseAdmin,
  initFirebaseAdmin,
  sendToUserDevices,
} from './lib/firebase.mjs';
import {
  buildWeeklyReminderMessage,
  extractUserTokens,
  getUpcomingSessions,
} from './lib/sessions.mjs';

async function main() {
  const { app, db, messaging } = initFirebaseAdmin();

  try {
    const [sessionsSnap, tokensSnap] = await Promise.all([
      db.ref('sessions').get(),
      db.ref('webTokens').get(),
    ]);

    const upcoming = getUpcomingSessions(sessionsSnap.val());
    if (upcoming.length === 0) {
      console.log('Aucune session à venir non annulée. Rappel hebdo ignoré.');
      return;
    }

    const nextSession = upcoming[0];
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

      const { title, body } = buildWeeklyReminderMessage(uid, nextSession);
      const stats = await sendToUserDevices(db, messaging, uid, entries, {
        title,
        body,
        url: '/',
        tag: 'dndnb-weekly-reminder',
      });

      totalSent += stats.sent;
      totalFailed += stats.failed;
      totalPruned += stats.pruned;
    }

    console.log(
      `Rappel hebdo terminé : ${totalSent} envoyé(s), ${totalFailed} échec(s), ${totalPruned} token(s) obsolète(s) supprimé(s).`
    );
  } finally {
    await closeFirebaseAdmin(app);
  }
}

main().catch((err) => {
  console.error('❌ Erreur rappel hebdo :', err);
  process.exit(1);
});
