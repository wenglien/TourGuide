import { emptyBooking, type BookingDraft, type BookingType } from '../model';
import { addDays, isIsoDate } from './dates';

/*
 * Reads confirmation emails (.eml or pasted text) and calendar files on the device.
 * Nothing is sent anywhere. The result is a draft: the user always reviews it before saving.
 */
export interface TripRange { startDate: string; days: number }

const pad = (n: number | string) => String(n).padStart(2, '0');

// ---------- plain text ----------
const TYPE_WORDS: [BookingType, RegExp][] = [
    ['flight', /航班|班機|登機|機票|航空|\bflight\b|\bairlines?\b|\bairways\b|boarding/i],
    ['train', /高鐵|台鐵|臺鐵|新幹線|車次|火車票|\btrain\b|shinkansen|\brail(way)?\b/i],
    ['stay', /住宿|入住|退房|訂房|飯店|酒店|旅館|民宿|check-?in|check-?out|\bhotel\b|\bhostel\b|\bnights?\b/i],
    ['food', /訂位|餐廳|用餐|\brestaurant\b|\btable for\b/i],
    ['ticket', /門票|票券|入場|憑證|電子票|\btickets?\b|\badmission\b|\bvoucher\b/i],
];

export const guessType = (text: string): BookingType => {
    let best: BookingType = 'other';
    let score = 0;
    for (const [type, re] of TYPE_WORDS) {
        const n = text.match(new RegExp(re.source, 'gi'))?.length ?? 0;
        if (n > score) { best = type; score = n; }
    }
    return best;
};

const REF = new RegExp(
    '(?:訂位代[號碼]|訂位編號|預[訂約定](?:編號|代碼|號碼)|訂[單房](?:編號|號碼|代碼)|確認(?:碼|號碼|編號|代碼)|取票(?:號碼|序號|代碼)|票號|憑證(?:號碼|編號)'
    + '|(?:booking|confirmation|reservation|order|voucher|ticket)\\s*(?:reference|ref\\.?|number|no\\.?|code|id|#)|\\bPNR\\b|record locator)'
    + '(?:\\s*\\([^)]*\\)|\\s*（[^）]*）)?\\s*(?:is|為|是)?\\s*[:：#]?\\s*([A-Za-z0-9][A-Za-z0-9-]{3,29})', 'gi');

function findRef(text: string): string {
    for (const m of text.matchAll(REF)) {
        // "booking number confirmed" isn't a number: codes have a digit or are all capitals.
        if (/\d/.test(m[1]) || m[1] === m[1].toUpperCase()) return m[1];
    }
    return '';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';

interface Found { date: string; at: number; end: number }

function findDates(text: string, range: TripRange): Found[] {
    const out: Found[] = [];
    const push = (y: string | number | undefined, m: number, d: number, match: RegExpMatchArray) => {
        let date = `${y ?? range.startDate.slice(0, 4)}-${pad(m)}-${pad(d)}`;
        // No year printed: a January date on a December trip belongs to the next year.
        if (y === undefined && isIsoDate(date) && date < addDays(range.startDate, -180)) {
            date = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
        }
        const at = match.index!;
        const end = at + match[0].length;
        if (isIsoDate(date) && !out.some((f) => at < f.end && end > f.at)) out.push({ date, at, end });
    };
    for (const m of text.matchAll(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?!\d)/g)) push(m[1], +m[2], +m[3], m);
    for (const m of text.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH},?\\s+(\\d{4})`, 'gi'))) {
        push(m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1], m);
    }
    for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'gi'))) {
        push(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2], m);
    }
    for (const m of text.matchAll(/(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*日/g)) push(undefined, +m[1], +m[2], m);
    return out.sort((a, b) => a.at - b.at);
}

function findTimes(text: string): string[] {
    const out: string[] = [];
    for (const m of text.matchAll(/(上午|早上|下午|晚上)?\s*(?<![\d:])(\d{1,2})[:：](\d{2})(?![\d])\s*(am|pm)?/gi)) {
        let h = Number(m[2]);
        if (h > 23 || Number(m[3]) > 59) continue;
        if ((/下午|晚上/.test(m[1] || '') || /pm/i.test(m[4] || '')) && h < 12) h += 12;
        if (/am/i.test(m[4] || '') && h === 12) h = 0;
        out.push(`${pad(h)}:${m[3]}`);
    }
    return out;
}

export function parseBookingText(text: string, range: TripRange, subject = ''): BookingDraft {
    const clean = text.replace(/\r/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    const draft = emptyBooking();
    draft.type = guessType(`${subject}\n${clean}`);
    draft.ref = findRef(`${subject}\n${clean}`);

    // The first date is often when the order was placed; prefer dates that fall inside the trip.
    const dates = findDates(clean, range);
    const last = addDays(range.startDate, range.days);
    const inTrip = dates.filter((d) => d.date >= addDays(range.startDate, -1) && d.date <= last);
    const usable = inTrip.length ? inTrip : dates;
    const first = usable[0];
    if (first) {
        draft.date = first.date;
        // A time belongs to the nearest date before it, so stop reading at the next date.
        const timesAfter = (f: Found) => {
            const next = dates.find((d) => d.at >= f.end);
            return findTimes(clean.slice(f.end, Math.min(f.end + 80, next?.at ?? Infinity)));
        };
        const times = timesAfter(first);
        draft.time = times[0] || '';
        const later = usable.find((d) => d.date > first.date);
        if (later) {
            draft.endDate = later.date;
            draft.endTime = timesAfter(later)[0] || '';
        } else if (times[1] && times[1] > draft.time) {
            draft.endTime = times[1];
        }
    }

    draft.url = clean.match(/https?:\/\/[^\s<>"'）)]+/)?.[0] ?? '';
    draft.place = clean.match(/(?:地址|地點|address|location)\s*[:：]\s*(.+)/i)?.[1].slice(0, 200).trim() ?? '';
    const flight = draft.type === 'flight' ? clean.match(/\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{2,4})\b/) : null;
    const firstLine = clean.split('\n').find((l) => l.trim().length > 1 && !/^https?:/.test(l.trim())) ?? '';
    const heading = (subject || firstLine).replace(/^\s*(?:(?:fwd?|re|轉寄|回覆)\s*[:：]\s*)+/i, '').trim();
    draft.title = (flight ? `${flight[1]}${flight[2]} ${heading}` : heading).slice(0, 80);
    return draft;
}

// ---------- calendar files ----------
export function parseIcs(ics: string): BookingDraft[] {
    const lines = ics.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
    const out: BookingDraft[] = [];
    let ev: Record<string, string> | null = null;
    let depth = 0;
    const text = (s = '') => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
    const when = (s = ''): [string, string] => {
        const m = s.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
        if (!m) return ['', ''];
        if (m[7]) {
            const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
            return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, `${pad(d.getHours())}:${pad(d.getMinutes())}`];
        }
        return [`${m[1]}-${m[2]}-${m[3]}`, m[4] ? `${m[4]}:${m[5]}` : ''];
    };
    for (const line of lines) {
        const m = line.match(/^([A-Z-]+)(?:;[^:]*)?:(.*)$/i);
        if (!m) continue;
        const key = m[1].toUpperCase();
        if (key === 'BEGIN') {
            if (m[2].toUpperCase() === 'VEVENT') { ev = {}; depth = 0; } else if (ev) depth += 1;
        } else if (key === 'END') {
            if (m[2].toUpperCase() === 'VEVENT' && ev) {
                const [date, time] = when(ev.DTSTART);
                const [rawEnd, endTime] = when(ev.DTEND);
                // An all-day event ends on the day after its last day.
                const endDate = rawEnd && !endTime ? addDays(rawEnd, -1) : rawEnd;
                const note = text(ev.DESCRIPTION);
                const title = text(ev.SUMMARY);
                out.push({
                    ...emptyBooking(), title: title.slice(0, 80), date, time,
                    endDate: endDate === date ? '' : endDate, endTime,
                    place: text(ev.LOCATION).slice(0, 200), url: /^https?:/.test(ev.URL || '') ? ev.URL : '',
                    note: note.slice(0, 1000), type: guessType(`${title}\n${note}`), ref: findRef(`${title}\n${note}`),
                });
                ev = null;
            } else if (ev) depth -= 1;
        } else if (ev && depth === 0) ev[key] = m[2]; // ignore VALARM's own fields
    }
    return out;
}

// ---------- .eml ----------
const bytesOf = (binary: string) => Uint8Array.from(binary, (c) => c.charCodeAt(0));
function decode(bytes: Uint8Array, charset: string): string {
    try { return new TextDecoder(charset || 'utf-8').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
const unQuote = (s: string) => s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
function unBase64(s: string): string {
    try { return atob(s.replace(/[^A-Za-z0-9+/=]/g, '')); } catch { return ''; }
}
const decodeHeader = (s: string) => s
    .replace(/\?=\s+=\?/g, '?==?')
    .replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, cs, enc, body) => decode(
        bytesOf(enc.toUpperCase() === 'B' ? unBase64(body) : unQuote(body.replace(/_/g, ' '))), cs));

export interface EmailFile { name: string; mime: string; bytes: Uint8Array }
export interface ParsedEmail { subject: string; text: string; html: string; ics: string; files: EmailFile[] }

/** `raw` must be the file read as latin1/binary, one char per byte. */
export function parseEml(raw: string): ParsedEmail {
    const mail: ParsedEmail = { subject: '', text: '', html: '', ics: '', files: [] };
    const walk = (part: string, depth: number) => {
        const cut = part.search(/\r?\n\r?\n/);
        const head = (cut < 0 ? part : part.slice(0, cut)).replace(/\r?\n[ \t]+/g, ' ');
        const body = cut < 0 ? '' : part.slice(cut).replace(/^\r?\n\r?\n/, '');
        const header = (n: string) => head.match(new RegExp(`^${n}:\\s*(.*)$`, 'im'))?.[1].trim() ?? '';
        const type = header('Content-Type') || 'text/plain';
        const mime = type.split(';')[0].trim().toLowerCase();
        if (depth === 0) mail.subject = decodeHeader(header('Subject'));
        const boundary = type.match(/boundary="?([^";]+)"?/i)?.[1];
        if (mime.startsWith('multipart/') && boundary && depth < 8) {
            part.slice(cut < 0 ? 0 : cut).split(`--${boundary}`).slice(1)
                .filter((p) => !p.startsWith('--')).forEach((p) => walk(p.replace(/^[ \t]*\r?\n/, ''), depth + 1));
            return;
        }
        if (mime === 'message/rfc822' && depth < 8) { walk(body, depth + 1); return; }
        const enc = header('Content-Transfer-Encoding').toLowerCase();
        const bytes = bytesOf(enc === 'base64' ? unBase64(body) : enc === 'quoted-printable' ? unQuote(body) : body);
        const charset = type.match(/charset="?([^";]+)"?/i)?.[1] ?? 'utf-8';
        const name = decodeHeader((header('Content-Disposition').match(/filename="?([^";]+)"?/i) ?? type.match(/name="?([^";]+)"?/i))?.[1] ?? '');
        if (mime === 'text/calendar') mail.ics ||= decode(bytes, charset);
        else if (/^attachment/i.test(header('Content-Disposition')) || /^(application|image)\//.test(mime)) {
            if (name) mail.files.push({ name, mime, bytes });
        } else if (mime === 'text/html') mail.html ||= decode(bytes, charset);
        else if (mime === 'text/plain') mail.text ||= decode(bytes, charset);
    };
    walk(raw, 0);
    return mail;
}
