// security-txt-expiry.mjs — reads the Expires field of a security.txt (RFC 9116) for the post-deploy smoke check (smoke-live.mjs).
// RFC 9116 requires exactly one Expires field, an RFC 3339 date-time, and advises less than a year ahead; a file past its
// date must be treated as stale. The check warns MIN_DAYS ahead so there is time to renew it (where the website sets SECURITY_TXT_ISSUED, in the website repository).

export const MIN_DAYS = 30;
const DAY_MS = 86400000;
const RFC3339 = /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;

/**
 * @param {string} text the body of security.txt
 * @param {Date} [now]
 * @returns {{ ok: true, expires: string, daysLeft: number } | { ok: false, error: string, expires?: string, daysLeft?: number }}
 *   daysLeft is whole days from now to the date, rounded down; exactly MIN_DAYS passes, less fails.
 */
export function checkSecurityTxtExpiry(text, now = new Date(), minDays = MIN_DAYS) {
  // Field names are case-insensitive; comment lines start with #.
  const values = String(text).split(/\r?\n/).map((line) => line.match(/^expires[ \t]*:[ \t]*(.*?)[ \t]*$/i)).filter(Boolean).map((m) => m[1]);
  if (!values.length) return { ok: false, error: 'no Expires field' };
  if (values.length > 1) return { ok: false, error: `${values.length} Expires fields; RFC 9116 allows exactly one` };
  const [expires] = values;
  const at = RFC3339.test(expires) ? Date.parse(expires) : NaN;
  if (Number.isNaN(at)) return { ok: false, error: `Expires is not an RFC 3339 date-time: ${JSON.stringify(expires)}` };
  const daysLeft = Math.floor((at - now.getTime()) / DAY_MS);
  if (at <= now.getTime()) return { ok: false, expires, daysLeft, error: `expired on ${expires}` };
  if (daysLeft < minDays) return { ok: false, expires, daysLeft, error: `expires on ${expires}, ${daysLeft} day(s) left (less than ${minDays})` };
  return { ok: true, expires, daysLeft };
}
