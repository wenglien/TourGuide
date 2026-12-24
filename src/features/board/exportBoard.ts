import type { Booking, Trip, TripFile } from './model';
import { addDays, dayDate } from './logic/dates';
import type { TimedStop } from './logic/schedule';
import { fromMinutes } from '../../lib/clock';

type T = (key: string, params?: Record<string, string | number>) => string;

function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
const fileName = (s: string) => s.replace(/[\\/:*?"<>|]/g, '_');

// ---------- calendar ----------
const icsText = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');

/** Lines may hold 75 bytes; CJK takes three each. */
function fold(line: string): string {
    const enc = new TextEncoder();
    let out = '';
    let size = 0;
    for (const ch of line) {
        const n = enc.encode(ch).length;
        if (size + n > 73) { out += '\r\n '; size = 1; }
        out += ch;
        size += n;
    }
    return out;
}

export function toIcs(trip: Trip, days: TimedStop[][], bookings: Booking[], t: T): string {
    const stamp = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
    // Floating times: 09:00 means 09:00 wherever the traveller is.
    const at = (date: string, minutes: number) =>
        `${addDays(date, Math.floor(minutes / 1440)).replace(/-/g, '')}T${fromMinutes(minutes).replace(':', '')}00`;
    const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TourGuide//Trip//ZH', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsText(trip.title)}`];
    const event = (uid: string, times: string[], title: string, place: string, note: string, alarm: number | null) => {
        lines.push('BEGIN:VEVENT', `UID:${uid}@tourguide`, `DTSTAMP:${stamp}`, ...times, `SUMMARY:${icsText(title)}`);
        if (place) lines.push(`LOCATION:${icsText(place)}`);
        if (note) lines.push(`DESCRIPTION:${icsText(note)}`);
        if (alarm !== null) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, `TRIGGER:-PT${alarm}M`, 'END:VALARM');
        lines.push('END:VEVENT');
    };
    days.forEach((day, i) => day.forEach((s) => {
        const date = dayDate(trip.startDate, i + 1);
        event(s.stop.id, [`DTSTART:${at(date, s.arrive)}`, `DTEND:${at(date, s.depart)}`], s.stop.name, s.stop.address, s.stop.note, (s.legBefore?.minutes ?? 0) + 10);
    }));
    bookings.filter((b) => b.date).forEach((b) => {
        const note = [b.ref && `${t('board.booking.ref')} ${b.ref}`, b.note].filter(Boolean).join('\n');
        const title = `${t(`board.booking.type.${b.type}`)}: ${b.title}`;
        if (!b.time) {
            event(b.id, [`DTSTART;VALUE=DATE:${b.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(b.endDate || b.date, 1).replace(/-/g, '')}`], title, b.place, note, null);
        } else {
            // A stay's check-out isn't the end of an event; just mark the start.
            const end = b.endTime && b.type !== 'stay' ? at(b.endDate || b.date, mins(b.endTime)) : at(b.date, mins(b.time) + 60);
            event(b.id, [`DTSTART:${at(b.date, mins(b.time))}`, `DTEND:${end}`], title, b.place, note, 60);
        }
    });
    lines.push('END:VCALENDAR');
    return lines.map(fold).join('\r\n');
}

export const downloadIcs = (trip: Trip, days: TimedStop[][], bookings: Booking[], t: T) =>
    download(new Blob([toIcs(trip, days, bookings, t)], { type: 'text/calendar' }), `${fileName(trip.title)}.ics`);

// ---------- PDF ----------
/**
 * Each block is drawn on its own so a page break never cuts through a line.
 * Text goes in through textContent: trip data is written by other people.
 */
export async function downloadPdf(trip: Trip, days: TimedStop[][], bookings: Booking[], files: TripFile[], t: T) {
    const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:640px;background:#fff;color:#10122B;'
        + 'font:15px/1.5 "Chiron GoRound TC","PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif;';
    document.body.appendChild(host);

    const el = (css: string, text = '', ...kids: HTMLElement[]) => {
        const d = document.createElement('div');
        d.style.cssText = `box-sizing:border-box;${css}`;
        d.textContent = text;
        d.append(...kids);
        return d;
    };
    const blocks: HTMLElement[] = [];
    const heading = (text: string) => blocks.push(el('font-size:19px;font-weight:700;padding:18px 0 12px;border-bottom:3px solid #10122B;', text));

    blocks.push(el('padding-bottom:10px;', '', el('font-size:28px;font-weight:700;', trip.title),
        el('color:#4D5A8C;', `${trip.startDate} – ${dayDate(trip.startDate, trip.days)}`)));

    const small = 'font-size:13px;color:#4D5A8C;overflow-wrap:anywhere;';
    if (bookings.length) {
        heading(t('board.tab.bookings'));
        bookings.forEach((b) => blocks.push(el('padding:7px 0 13px;border-bottom:1px solid #B6CDEA;', '',
            el('font-weight:700;overflow-wrap:anywhere;', `${t(`board.booking.type.${b.type}`)} ${b.title}`),
            ...(b.ref ? [el('font-size:17px;font-weight:700;', `${t('board.booking.ref')} ${b.ref}`)] : []),
            el(small, [`${b.date} ${b.time}`.trim(), `${b.endDate} ${b.endTime}`.trim()].filter(Boolean).join(' – ')),
            ...(b.place ? [el(small, b.place)] : []),
            ...(b.note ? [el(`${small}white-space:pre-wrap;`, b.note)] : []))));
    }
    days.forEach((day, i) => {
        if (!day.length) return;
        heading(`${t('generator.day', { n: i + 1 })} ${dayDate(trip.startDate, i + 1)}`);
        day.forEach((s) => blocks.push(el('display:flex;padding:7px 0 13px;border-bottom:1px solid #B6CDEA;', '',
            el('flex:none;width:110px;font-weight:700;', `${fromMinutes(s.arrive)}–${fromMinutes(s.depart)}`),
            el('flex:1;min-width:0;', '', el('font-weight:700;overflow-wrap:anywhere;', s.stop.name),
                ...(s.legBefore ? [el(small, legText(s.legBefore, t))] : []),
                ...(s.stop.address ? [el(small, s.stop.address)] : []),
                ...(s.stop.note ? [el(`${small}white-space:pre-wrap;`, s.stop.note)] : [])))));
    });
    blocks.push(el(`${small}padding:14px 0;`, t('board.pdf.footer', { date: new Date().toLocaleDateString() })));

    try {
        const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
        const margin = 12;
        const width = 210 - margin * 2;
        const bottom = 297 - margin;
        let y = margin;
        const place = (data: string, h: number) => {
            if (y + h > bottom && y > margin) { pdf.addPage(); y = margin; }
            // A single block taller than a page is shrunk to fit rather than cut.
            const fit = Math.min(1, (bottom - margin) / h);
            pdf.addImage(data, 'JPEG', margin, y, width * fit, h * fit);
            y += h * fit;
        };
        for (const block of blocks) {
            host.replaceChildren(block);
            const canvas = await html2canvas(host, { scale: 2, backgroundColor: '#ffffff', logging: false });
            place(canvas.toDataURL('image/jpeg', 0.9), (canvas.height * width) / canvas.width);
        }
        for (const f of files.filter((x) => x.mime === 'image/jpeg' && bookings.some((b) => b.id === x.bookingId))) {
            const data = `data:${f.mime};base64,${f.data.toBase64()}`;
            const { width: w, height: h } = pdf.getImageProperties(data);
            const k = Math.min(width / w, (bottom - margin) / h);
            pdf.addPage();
            pdf.addImage(data, 'JPEG', margin, margin, w * k, h * k);
            y = bottom;
        }
        download(pdf.output('blob'), `${fileName(trip.title)}.pdf`);
    } finally {
        host.remove();
    }
}

export function legText(leg: NonNullable<TimedStop['legBefore']>, t: T): string {
    return t(leg.estimated ? 'board.leg.about' : 'board.leg.exact', { mode: t(`board.mode.${leg.mode}`), n: leg.minutes });
}
