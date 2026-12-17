import { initFirebaseAdmin, sendToUserDevices } from './lib/firebase.mjs';
import { extractUserTokens, getUpcomingSessions } from './lib/sessions.mjs';

function buildSessionLabel(session) {
  return session.title
    ? `${session.title} (${session.date})`
    : session.date;
}

function buildMessageForUser(uid, upcoming) {
  const nextSession = upcoming[0];
  const nextLabel = buildSessionLabel(nextSession);
  const presentCount = Object.values(nextSession.availability).filter(
    (v) => v === true
  ).length;

  const unanswered = upcoming.filter(
    (s) => s.availability[uid] === undefined || s.availability[uid] === null
  );

  if (unanswered.length === 0) {
    return {
      title: '🎲 D&D&B — Rappel hebdo',
      body: `Prochaine session : ${nextLabel} • Statut : ${nextSession.status} (${presentCount} présent(s)).`,
    };
  }

  if (unanswered.length === 1 && unanswered[0].id === nextSession.id) {
    return {
      title: '⏳ D&D&B — Ta dispo est attendue !',
      body: `Prochaine session : ${nextLabel} (${nextSession.status}, ${presentCount} présent(s)). Pense à indiquer si tu viens !`,
    };
  }

  if (unanswered.length === 1) {
    return {
      title: '⏳ D&D&B — Ta dispo est attendue !',
      body: `Prochaine session : ${nextLabel}. Tu n'as pas encore répondu pour le ${unanswered[0].date}.`,
    };
  }

  return {
    title: '⏳ D&D&B — Dispos attendues !',
    body: `Prochaine session : ${nextLabel}. Tu as ${unanswered.length} sessions sans réponse, pense à voter !`,
  };
}

async function main() {
  const { db, messaging } = initFirebaseAdmin();

  const [sessionsSnap, tokensSnap] = await Promise.all([
    db.ref('sessions').get(),
    db.ref('webTokens').get(),
  ]);

  const upcoming = getUpcomingSessions(sessionsSnap.val());
  if (upcoming.length === 0) {
    console.log('Aucune session à venir non annulée. Rappel hebdo ignoré.');
    return;
  }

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

    const { title, body } = buildMessageForUser(uid, upcoming);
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
}

main().catch((err) => {
  console.error('❌ Erreur rappel hebdo :', err);
  process.exit(1);
});
