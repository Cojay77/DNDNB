import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWeeklyReminderMessage,
  extractUserTokens,
  getUpcomingSessions,
  isPermanentTokenError,
  parseSessionDateKey,
} from './lib/sessions.mjs';

test('parseSessionDateKey parses French session date strings', () => {
  assert.equal(parseSessionDateKey('Samedi 24 mai 2025'), '2025-05-24');
  assert.equal(parseSessionDateKey('Lundi 1er décembre 2026'), '2026-12-01');
  assert.equal(parseSessionDateKey('  4 août 2026 '), '2026-08-04');
  assert.equal(parseSessionDateKey('date invalide'), null);
});

test('getUpcomingSessions filters past and cancelled sessions and sorts chronologically', () => {
  const now = new Date('2026-12-17T09:00:00+01:00');
  const sessions = {
    past: { date: 'Samedi 12 décembre 2026', title: 'Passée', status: 'confirmée' },
    cancelled: { date: 'Samedi 26 décembre 2026', title: 'Annulée', status: 'annulée' },
    later: { date: 'Samedi 2 janvier 2027', title: 'Janvier', status: 'prévue' },
    next: {
      date: 'Dimanche 20 décembre 2026',
      title: 'Noël',
      status: 'confirmée',
      availability: { u1: true },
    },
  };

  const upcoming = getUpcomingSessions(sessions, now);
  assert.deepEqual(
    upcoming.map((s) => s.id),
    ['next', 'later']
  );
  assert.equal(upcoming[0].availability.u1, true);
});

test('extractUserTokens handles legacy strings and multi-device maps', () => {
  assert.deepEqual(extractUserTokens('legacy-tok'), [
    { key: null, token: 'legacy-tok' },
  ]);

  assert.deepEqual(
    extractUserTokens({
      android_1: { token: 'tok-a', platform: 'android_pwa' },
      ios_1: { token: 'tok-b', platform: 'ios_pwa' },
      dup: { token: 'tok-a', platform: 'web' },
      empty: { token: '' },
    }),
    [
      { key: 'android_1', token: 'tok-a' },
      { key: 'ios_1', token: 'tok-b' },
    ]
  );
});

test('buildWeeklyReminderMessage nudges only when next upcoming session has no response', () => {
  const nextSession = {
    id: 'next',
    title: 'La Taverne',
    date: 'Dimanche 20 décembre 2026',
    status: 'confirmée',
    availability: { u_yes: true, u_no: false },
  };

  const responderMsg = buildWeeklyReminderMessage('u_yes', nextSession);
  assert.match(responderMsg.title, /Rappel hebdo/);

  const absentResponderMsg = buildWeeklyReminderMessage('u_no', nextSession);
  assert.match(absentResponderMsg.title, /Rappel hebdo/);

  const nonResponderMsg = buildWeeklyReminderMessage('u_missing', nextSession);
  assert.match(nonResponderMsg.title, /Ta dispo est attendue/);
  assert.match(nonResponderMsg.body, /La Taverne/);
});

test('isPermanentTokenError detects unregistered and THIRD_PARTY_PERMISSION_DENIED errors', () => {
  assert.equal(isPermanentTokenError('messaging/registration-token-not-registered'), true);
  assert.equal(isPermanentTokenError('messaging/invalid-argument'), true);
  assert.equal(
    isPermanentTokenError(
      'messaging/unknown-error',
      'Permission denied... errorCode: THIRD_PARTY_PERMISSION_DENIED'
    ),
    true
  );
  assert.equal(isPermanentTokenError('messaging/unknown-error', 'Transient 503'), false);
});
