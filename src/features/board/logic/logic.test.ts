import { describe, expect, it } from 'vitest';
import type { TripExpense, TripStop } from '../model';
import { addDays, dayDate, isIsoDate, weekday } from './dates';
import { buildDay, checkHours, detourKm, fromGooglePeriods, pathKm, shortestOrder } from './schedule';
import { settle } from './money';
import { parseBookingText, parseEml, parseIcs } from './importBooking';

const stop = (id: string, over: Partial<TripStop> = {}): TripStop => ({
    id, day: 1, order: 0, name: id, address: '', location: null, placeId: '', stay: 60, start: null, legMode: null,
    hours: null, hoursSource: null, hoursAt: null, website: '', note: '', checkedFor: null, ...over,
});
const range = { startDate: '2027-03-05', days: 4 };

describe('dates', () => {
    it('crosses months and years', () => {
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(dayDate('2027-02-27', 3)).toBe('2027-03-01');
        expect(weekday('2027-03-08')).toBe(1);
        expect(isIsoDate('2027-02-30')).toBe(false);
    });
});

describe('buildDay', () => {
    const leg = () => ({ mode: 'walk' as const, minutes: 10, estimated: false });
    it('chains stay and travel, waits for a fixed start', () => {
        const d = buildDay([stop('a'), stop('b'), stop('c', { start: '12:00' })], '09:00', leg);
        expect(d.map((x) => [x.arrive, x.depart])).toEqual([[540, 600], [610, 670], [720, 780]]);
        expect(d[2]).toMatchObject({ wait: 40, late: 0 });
    });
    it('reports being late for a fixed start', () => {
        const d = buildDay([stop('a', { start: '10:00', stay: 90 }), stop('b', { start: '11:00' })], '09:00', leg);
        expect(d[0].arrive).toBe(600);
        expect(d[1]).toMatchObject({ arrive: 700, late: 40 });
    });
});

describe('checkHours', () => {
    const tueToSun = [2, 3, 4, 5, 6, 0].map((d) => ({ d, o: 540, c: 1020 }));
    it('knows closed days, early, late and cut-short visits', () => {
        expect(checkHours(tueToSun, '2027-03-08', 600, 660)).toEqual({ kind: 'closed' }); // Monday
        expect(checkHours(tueToSun, '2027-03-09', 600, 660)).toEqual({ kind: 'ok' });
        expect(checkHours(tueToSun, '2027-03-09', 500, 560)).toEqual({ kind: 'early', at: '09:00' });
        expect(checkHours(tueToSun, '2027-03-09', 1000, 1060)).toEqual({ kind: 'cutShort', at: '17:00' });
        expect(checkHours(tueToSun, '2027-03-09', 1030, 1060)).toEqual({ kind: 'over', at: '17:00' });
        expect(checkHours(null, '2027-03-09', 1, 2)).toEqual({ kind: 'unknown' });
    });
    it('handles past-midnight closing over the week edge, and 24 h', () => {
        const bar = [{ d: 6, o: 1080, c: 1560 }]; // Sat 18:00 – Sun 02:00
        expect(checkHours(bar, '2027-03-07', 30, 90)).toEqual({ kind: 'ok' });
        expect(checkHours(fromGooglePeriods([{ open: { day: 0, time: '0000' } }]), '2027-03-10', 1400, 1500)).toEqual({ kind: 'ok' });
        expect(fromGooglePeriods([{ open: { day: 6, time: '1800' }, close: { day: 0, time: '0200' } }])).toEqual(bar);
    });
    it('sees a lunch break', () => {
        const split = [{ d: 2, o: 660, c: 840 }, { d: 2, o: 1020, c: 1260 }];
        expect(checkHours(split, '2027-03-09', 900, 960)).toEqual({ kind: 'early', at: '17:00' });
    });
});

describe('shortestOrder', () => {
    const at = (id: string, lng: number, over: Partial<TripStop> = {}) => stop(id, { location: { lat: 25, lng }, ...over });
    it('removes a zigzag and keeps the start', () => {
        const zig = [at('a', 121), at('c', 121.04), at('b', 121.02), at('d', 121.06)];
        expect(shortestOrder(zig).map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
        expect(detourKm(zig)).toBeGreaterThan(3);
        expect(detourKm(shortestOrder(zig))).toBe(0);
    });
    it('never moves a fixed-time stop', () => {
        const zig = [at('a', 121), at('d', 121.06, { start: '10:00' }), at('c', 121.04), at('b', 121.02), at('e', 121.0)];
        const next = shortestOrder(zig);
        expect(next[1].id).toBe('d');
        expect(pathKm(next)).toBeLessThanOrEqual(pathKm(zig));
    });
});

describe('settle', () => {
    const e = (over: Partial<TripExpense>): TripExpense => ({
        id: 'x', kind: 'spend', type: 'food', title: '', amount: 0, currency: 'TWD', rate: 1, date: '', paidBy: 'a', splitWith: ['a', 'b', 'c'], ...over,
    });
    it('splits, converts and nets out', () => {
        const s = settle([e({ amount: 900 }), e({ amount: 3000, currency: 'JPY', rate: 0.21, paidBy: 'b', splitWith: ['a', 'b'] })], 'TWD');
        expect(s.total).toBe(1530);
        expect(s.transfers).toEqual([{ from: 'c', to: 'a', amount: 285 }, { from: 'c', to: 'b', amount: 15 }]);
    });
    it('loses nothing to rounding', () => {
        const s = settle([e({ amount: 100 })], 'TWD');
        expect(Object.values(s.share).reduce((x, y) => x + y, 0)).toBe(100);
        expect(settle([e({ amount: 100 })], 'USD').transfers.reduce((x, y) => x + y.amount, 0)).toBeCloseTo(66.67, 1);
    });
    it('a payback clears the debt without counting as spending', () => {
        const s = settle([e({ amount: 200, splitWith: ['a', 'b'] }), e({ kind: 'payback', amount: 100, paidBy: 'b', splitWith: ['a'] })], 'TWD');
        expect(s).toMatchObject({ total: 200, transfers: [] });
    });
});

describe('booking import', () => {
    it('reads a Chinese hotel confirmation and skips the order date', () => {
        const d = parseBookingText('京都花旅館 訂房確認\n訂購日期：2026/12/01 10:22\n訂單編號：HK-88231907\n入住：2027年3月5日 15:00\n退房：2027年3月7日 11:00\n地址：京都市下京區 123', range);
        expect(d).toMatchObject({ type: 'stay', ref: 'HK-88231907', date: '2027-03-05', time: '15:00', endDate: '2027-03-07', endTime: '11:00', place: '京都市下京區 123' });
    });
    it('reads an English flight', () => {
        const d = parseBookingText('Your booking number confirmed.\nBooking reference: X7KQ2P\nFlight BR 198\nDeparts 5 Mar 2027 08:50 arrives 12:35 pm', range, 'Fwd: EVA Air e-ticket');
        expect(d).toMatchObject({ type: 'flight', ref: 'X7KQ2P', date: '2027-03-05', time: '08:50', endTime: '12:35', title: 'BR198 EVA Air e-ticket' });
    });
    it('puts a yearless January date in the next year', () => {
        expect(parseBookingText('餐廳訂位 1月2日 下午6:30', { startDate: '2026-12-30', days: 5 })).toMatchObject({ type: 'food', date: '2027-01-02', time: '18:30' });
    });
    it('leaves fields empty rather than guessing', () => {
        expect(parseBookingText('hello', range)).toMatchObject({ type: 'other', ref: '', date: '', time: '' });
    });
    it('reads .ics, ignoring its alarm', () => {
        const [a, b] = parseIcs('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:teamLab 門票\\, 2 張\r\nDTSTART;TZID=Asia/Tokyo:20270306T140000\r\nDTEND;TZID=Asia/Tokyo:20270306T160000\r\nLOCATION:Kyo\r\n to\r\nBEGIN:VALARM\r\nDESCRIPTION:Reminder\r\nEND:VALARM\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:Hotel\r\nDTSTART;VALUE=DATE:20270305\r\nDTEND;VALUE=DATE:20270307\r\nEND:VEVENT\r\nEND:VCALENDAR');
        expect(a).toMatchObject({ title: 'teamLab 門票, 2 張', type: 'ticket', date: '2027-03-06', time: '14:00', endTime: '16:00', place: 'Kyoto', note: '' });
        expect(b).toMatchObject({ date: '2027-03-05', endDate: '2027-03-06' });
    });
    it('reads a multipart .eml with encoded headers, body and attachment', () => {
        const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
        const raw = ['Subject: =?UTF-8?B?' + b64('高鐵訂位') + '?=', 'Content-Type: multipart/mixed; boundary="xx"', '', '--xx',
            'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64('訂位代號：01234567'), '--xx',
            'Content-Type: application/pdf; name="t.pdf"', 'Content-Disposition: attachment; filename="t.pdf"', 'Content-Transfer-Encoding: base64', '', btoa('%PDF'), '--xx--'].join('\r\n');
        const m = parseEml(raw);
        expect(m).toMatchObject({ subject: '高鐵訂位', text: '訂位代號：01234567' });
        expect(m.files).toHaveLength(1);
        expect(new TextDecoder().decode(m.files[0].bytes)).toBe('%PDF');
    });
});
