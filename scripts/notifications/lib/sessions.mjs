const FRENCH_MONTHS = {
  janvier: 1,
  janv: 1,
  fevrier: 2,
  fevr: 2,
  mars: 3,
  avril: 4,
  avr: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  juil: 7,
  aout: 8,
  septembre: 9,
  sept: 9,
  sep: 9,
  octobre: 10,
  oct: 10,
  novembre: 11,
  nov: 11,
  decembre: 12,
  dec: 12,
};

function stripAccents(str) {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Parses French session date strings (e.g. "Samedi 24 mai 2025", "24 mai 2025")
 * into a sortable `YYYY-MM-DD` key, or `null` if invalid.
 */
export function parseSessionDateKey(dateStr) {
  if (typeof dateStr !== 'string' || !dateStr.trim()) return null;

  const cleaned = stripAccents(dateStr)
    .toLowerCase()
    .replace(/\b1er\b/g, '1')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const match = cleaned.match(/(?:^|\s)(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (!match) return null;

  const day = Number(match[1]);
  const month = FRENCH_MONTHS[match[2]];
  const year = Number(match[3]);
  if (!month || day < 1 || day > 31 || year < 2000) return null;

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

/**
 * Returns today's date in Europe/Paris as `YYYY-MM-DD`.
 */
export function getParisTodayKey(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Filters active sessions to upcoming, non-cancelled sessions sorted earliest first.
 */
export function getUpcomingSessions(sessionsMap, now = new Date()) {
  if (!sessionsMap || typeof sessionsMap !== 'object') return [];

  const todayKey = getParisTodayKey(now);
  const upcoming = [];

  for (const [id, raw] of Object.entries(sessionsMap)) {
    if (!raw || typeof raw !== 'object') continue;
    const status = String(raw.status ?? 'prévue').trim();
    if (status.toLowerCase() === 'annulée') continue;

    const dateStr = String(raw.date ?? '').trim();
    const dateKey = parseSessionDateKey(dateStr);
    if (!dateKey || dateKey < todayKey) continue;

    upcoming.push({
      id,
      title: String(raw.title ?? '').trim(),
      date: dateStr,
      dateKey,
      status,
      availability:
        raw.availability && typeof raw.availability === 'object'
          ? raw.availability
          : {},
    });
  }

  upcoming.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  return upcoming;
}

/**
 * Extracts unique `{ key, token }` entries from a user's `webTokens/<uid>` node,
 * supporting both the multi-device map and legacy single-string format.
 */
export function extractUserTokens(rawNode) {
  if (!rawNode) return [];
  const seen = new Set();
  const entries = [];

  if (typeof rawNode === 'string') {
    const token = rawNode.trim();
    if (token) entries.push({ key: null, token });
    return entries;
  }

  if (typeof rawNode === 'object') {
    for (const [key, value] of Object.entries(rawNode)) {
      const token =
        typeof value === 'string'
          ? value.trim()
          : typeof value?.token === 'string'
            ? value.token.trim()
            : '';
      if (token && !seen.has(token)) {
        seen.add(token);
        entries.push({ key, token });
      }
    }
  }

  return entries;
}

/**
 * Builds the weekly reminder notification for [uid] based strictly on the next
 * upcoming session (`upcoming[0]`). Non-responders are nudged only if they
 * have not answered that next session; further sessions are not nudged.
 */
export function buildWeeklyReminderMessage(uid, nextSession) {
  const nextLabel = nextSession.title
    ? `${nextSession.title} (${nextSession.date})`
    : nextSession.date;
  const presentCount = Object.values(nextSession.availability || {}).filter(
    (v) => v === true
  ).length;

  const response = nextSession.availability?.[uid];
  const hasResponded = response !== undefined && response !== null;

  if (!hasResponded) {
    return {
      title: '⏳ D&D&B — Ta dispo est attendue !',
      body: `Prochaine session : ${nextLabel} (${nextSession.status}, ${presentCount} présent(s)). Pense à indiquer si tu viens !`,
    };
  }

  return {
    title: '🎲 D&D&B — Rappel hebdo',
    body: `Prochaine session : ${nextLabel} • Statut : ${nextSession.status} (${presentCount} présent(s)).`,
  };
}

const PERMANENT_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/**
 * Returns true if an FCM send error means the token is permanently dead
 * (unregistered, malformed, or rejected with 403 THIRD_PARTY_PERMISSION_DENIED
 * due to a mismatched/revoked VAPID push subscription).
 */
export function isPermanentTokenError(code, message = '') {
  if (PERMANENT_TOKEN_ERROR_CODES.has(code)) return true;
  return (
    code === 'messaging/unknown-error' &&
    String(message).includes('THIRD_PARTY_PERMISSION_DENIED')
  );
}
