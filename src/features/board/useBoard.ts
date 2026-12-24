import { useEffect, useMemo, useRef, useState } from 'react';
import type { FirestoreError } from 'firebase/firestore';
import { watchSub, watchTrip, type SnapMeta, type Sub } from './boardService';
import { byOrder } from './logic/schedule';
import type { Booking, Trip, TripExpense, TripFile, TripStop } from './model';

export const syncedKey = (tripId: string) => `tg.trip.${tripId}.synced`;

export function useOnline(): boolean {
    const [online, setOnline] = useState(navigator.onLine);
    useEffect(() => {
        const update = () => setOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
    }, []);
    return online;
}

/** True only once `flag` has held for a while, so quick saves don't flash a message. */
export function useLasting(flag: boolean, ms = 3000): boolean {
    const [held, setHeld] = useState(false);
    useEffect(() => {
        if (!flag) return;
        const timer = setTimeout(() => setHeld(true), ms);
        return () => { clearTimeout(timer); setHeld(false); };
    }, [flag, ms]);
    return flag && held;
}

/** Live copy of a trip and everything in it. Attachments are included so they're on the device before they're needed. */
export function useBoard(tripId: string, uid: string | undefined) {
    const [trip, setTrip] = useState<Trip | null>(null);
    const [denied, setDenied] = useState(false);
    const [stops, setStops] = useState<TripStop[]>([]);
    const [bookings, setBookings] = useState<Booking[]>([]);
    const [files, setFiles] = useState<TripFile[]>([]);
    const [expenses, setExpenses] = useState<TripExpense[]>([]);
    const [metas, setMetas] = useState<Record<string, SnapMeta>>({});
    const [syncedAt, setSyncedAt] = useState<number | null>(() => Number(localStorage.getItem(syncedKey(tripId))) || null);
    const seen = useRef(false);

    useEffect(() => {
        if (!uid) return;
        const stopFns = new Map<string, () => void>();
        const timers: number[] = [];
        let closed = false;
        const meta = (name: string) => (m: SnapMeta) => setMetas((prev) => (
            prev[name]?.fromCache === m.fromCache && prev[name]?.pending === m.pending ? prev : { ...prev, [name]: m }));

        // A trip made offline reaches the server a moment after its listeners do, so a first
        // refusal on a trip we already hold isn't final.
        const listen = (name: string, start: (fail: (e: FirestoreError) => void) => () => void, giveUp: () => void, tries = 0) => {
            if (closed) return;
            stopFns.set(name, start((e) => {
                if (e.code === 'permission-denied' && seen.current && tries < 3) {
                    timers.push(window.setTimeout(() => listen(name, start, giveUp, tries + 1), 1500));
                } else giveUp();
            }));
        };

        listen('trip', (fail) => watchTrip(tripId, (t, m) => {
            // An empty cache answers "no such trip" before the server has been asked.
            if (!t) { if (!m.fromCache || !navigator.onLine) setDenied(true); return; }
            seen.current = true;
            setDenied(false);
            setTrip(t);
            meta('trip')(m);
        }, fail), () => setDenied(true));

        const sub = <T,>(name: Sub, set: (rows: T[]) => void) => listen(name, (fail) => watchSub<T>(tripId, name, (rows, m) => {
            set(rows);
            meta(name)(m);
        }, fail), () => undefined);
        sub<TripStop>('stops', setStops);
        sub<Booking>('bookings', setBookings);
        sub<TripFile>('files', setFiles);
        sub<TripExpense>('expenses', setExpenses);

        return () => { closed = true; timers.forEach(clearTimeout); stopFns.forEach((stop) => stop()); };
    }, [tripId, uid]);

    const all = Object.values(metas);
    const live = all.length === 5 && all.every((m) => !m.fromCache);
    const pending = all.some((m) => m.pending);

    useEffect(() => {
        if (!live) return;
        const now = Date.now();
        localStorage.setItem(syncedKey(tripId), String(now));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- records when the server last confirmed this copy
        setSyncedAt(now);
    }, [live, tripId, stops, bookings, files]);

    const byDay = useMemo(() => {
        const days = new Map<number, TripStop[]>();
        [...stops].sort(byOrder).forEach((s) => days.set(s.day, [...(days.get(s.day) ?? []), s]));
        return days;
    }, [stops]);

    return { trip, denied, stops, byDay, bookings, files, expenses, live, pending, syncedAt };
}
export type Board = ReturnType<typeof useBoard>;

/** Names for everyone in the trip; people who left keep theirs so old expenses still read right. */
export function peopleOf(trip: Trip) {
    const active = [...trip.memberIds, ...Object.keys(trip.guests)];
    const name = (id: string) => trip.members[id]?.name ?? trip.guests[id]?.name ?? '?';
    return { active, name };
}
