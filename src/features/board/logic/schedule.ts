import { fromMinutes, toMinutes } from '../../../lib/clock';
import type { LatLng, OpenPeriod, TravelMode, TripStop } from '../model';
import { weekday } from './dates';

export interface Leg { mode: TravelMode; minutes: number; estimated: boolean }

export interface TimedStop {
    stop: TripStop;
    /** Minutes since midnight; can pass 1440 on a very long day. */
    arrive: number;
    depart: number;
    /** Free time before a fixed start. */
    wait: number;
    /** Minutes past a fixed start on arrival. */
    late: number;
    legBefore: Leg | null;
}

export const byOrder = (a: TripStop, b: TripStop) => a.order - b.order || (a.id < b.id ? -1 : 1);

export function buildDay(stops: TripStop[], dayStart: string, legBetween: (a: TripStop, b: TripStop) => Leg | null): TimedStop[] {
    let clock = toMinutes(dayStart);
    return stops.map((stop, i) => {
        const legBefore = i > 0 ? legBetween(stops[i - 1], stop) : null;
        const reach = clock + (legBefore?.minutes ?? 0);
        const fixed = stop.start ? toMinutes(stop.start) : null;
        // The first stop defines when the day begins; it can't be early or late for itself.
        const arrive = fixed === null ? reach : i === 0 ? fixed : Math.max(reach, fixed);
        const timed: TimedStop = {
            stop,
            arrive,
            depart: arrive + stop.stay,
            wait: i > 0 ? arrive - reach : 0,
            late: fixed !== null && i > 0 ? Math.max(0, reach - fixed) : 0,
            legBefore,
        };
        clock = timed.depart;
        return timed;
    });
}

// ---------- opening hours ----------
export type HoursCheck =
    | { kind: 'unknown' | 'ok' | 'closed' }
    /** Arrives before it opens / after it closed / it closes during the visit. `at` is HH:MM. */
    | { kind: 'early' | 'over' | 'cutShort'; at: string };

const WEEK = 7 * 1440;

export function checkHours(hours: OpenPeriod[] | null, date: string, arrive: number, depart: number): HoursCheck {
    if (!hours) return { kind: 'unknown' };
    const base = weekday(date) * 1440;
    const from = base + arrive;
    const to = base + depart;
    // Every period on one line, including last week's and next week's, so nights over the week edge work.
    const spans = hours
        .flatMap((p) => [-WEEK, 0, WEEK].map((w) => ({ o: w + p.d * 1440 + p.o, c: w + p.d * 1440 + p.c })))
        .sort((a, b) => a.o - b.o);
    const now = spans.find((s) => from >= s.o && from < s.c);
    if (now) {
        // Back-to-back periods (24 h places split by day) count as one.
        let end = now.c;
        for (const s of spans) if (s.o <= end && s.c > end) end = s.c;
        return to <= end ? { kind: 'ok' } : { kind: 'cutShort', at: fromMinutes(end - base) };
    }
    const today = spans.filter((s) => s.o >= base && s.o < base + 1440);
    if (!today.length) return { kind: 'closed' };
    const next = today.find((s) => s.o > from);
    return next ? { kind: 'early', at: fromMinutes(next.o - base) } : { kind: 'over', at: fromMinutes(today[today.length - 1].c - base) };
}

/** Google's `periods` → ours. A single period with no close means open around the clock. */
interface GoogleTime { day: number; time: string }
export function fromGooglePeriods(periods: { open: GoogleTime; close?: GoogleTime }[] | undefined): OpenPeriod[] | null {
    if (!Array.isArray(periods) || !periods.length) return null;
    const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2));
    if (periods.length === 1 && !periods[0].close) return [{ d: 0, o: 0, c: WEEK }];
    return periods.flatMap((p) => {
        if (!p.close) return [];
        const o = mins(p.open.time);
        return [{ d: p.open.day, o, c: ((p.close.day - p.open.day + 7) % 7) * 1440 + mins(p.close.time) }];
    });
}

// ---------- detours ----------
export function km(a: LatLng, b: LatLng): number {
    const rad = (d: number) => (d * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
        + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function pathKm(stops: TripStop[]): number {
    const pts = stops.flatMap((s) => (s.location ? [s.location] : []));
    return pts.slice(1).reduce((sum, p, i) => sum + km(pts[i], p), 0);
}

/**
 * A shorter order for the day. The first stop, stops with a fixed start and stops
 * without a position keep their place; only the runs between them move.
 */
export function shortestOrder(stops: TripStop[]): TripStop[] {
    const pinned = (i: number) => i === 0 || Boolean(stops[i].start) || !stops[i].location;
    let best = [...stops];
    let i = 1;
    while (i < stops.length) {
        if (pinned(i)) { i += 1; continue; }
        let end = i;
        while (end < stops.length && !pinned(end)) end += 1;
        best = improveRun(best, i, end);
        i = end;
    }
    return best;
}

/** Best-improvement search over reversals and single moves inside [from, to). */
function improveRun(route: TripStop[], from: number, to: number): TripStop[] {
    let best = route;
    let bestKm = pathKm(best);
    for (;;) {
        let next: TripStop[] | null = null;
        for (let a = from; a < to; a++) {
            for (let b = from; b < to; b++) {
                if (a === b) continue;
                const moved = [...best];
                moved.splice(b, 0, ...moved.splice(a, 1));
                const tries = [moved];
                if (a < b) tries.push([...best.slice(0, a), ...best.slice(a, b + 1).reverse(), ...best.slice(b + 1)]);
                for (const t of tries) {
                    const d = pathKm(t);
                    if (d + 0.005 < bestKm) { next = t; bestKm = d; }
                }
            }
        }
        if (!next) return best;
        best = next;
    }
}

/** Kilometres saved by the shorter order, or 0 when it isn't worth mentioning. */
export function detourKm(stops: TripStop[]): number {
    const now = pathKm(stops);
    const saved = now - pathKm(shortestOrder(stops));
    return saved >= 0.5 && saved / now >= 0.15 ? saved : 0;
}
