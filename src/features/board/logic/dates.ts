/** Calendar-date maths on YYYY-MM-DD strings, done in UTC so no time zone can shift the day. */
const DAY_MS = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s)) && new Date(utc(s)).toISOString().startsWith(s);
export const addDays = (iso: string, n: number) => new Date(utc(iso) + n * DAY_MS).toISOString().slice(0, 10);
export const weekday = (iso: string) => new Date(utc(iso)).getUTCDay();
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY_MS);
export const dayDate = (startDate: string, day: number) => addDays(startDate, day - 1);
