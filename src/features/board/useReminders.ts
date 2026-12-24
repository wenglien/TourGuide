import { useEffect, useState } from 'react';
import type { Booking, Trip } from './model';
import type { TimedStop } from './logic/schedule';
import { fromMinutes, toMinutes } from '../../lib/clock';
import { localToday } from '../../lib/itinerary';

const LEAD_BOOKING = 60;
const LEAD_STOP = 10;

export interface NextUp { key: string; at: number; remindAt: number; name: string; time: string; travel: number | null; isBooking: boolean }

export async function notify(title: string, body: string, tag: string) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    // Chrome on Android only allows notifications through the service worker.
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag });
    else new Notification(title, { body, tag });
}

/** What's next today, with a one-off notification when it's time to go. Works while the page is open. */
export function useReminders(trip: Trip | null, today: TimedStop[], bookings: Booking[], text: (n: NextUp) => [string, string]) {
    const [tick, setTick] = useState(() => Date.now());
    useEffect(() => {
        const update = () => setTick(Date.now());
        const timer = setInterval(update, 30_000);
        document.addEventListener('visibilitychange', update);
        return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
    }, []);

    const now = new Date(tick);
    const minute = now.getHours() * 60 + now.getMinutes();
    const date = localToday();
    const events: NextUp[] = [
        ...today.map((s) => {
            const travel = s.legBefore?.minutes ?? 0;
            return { key: s.stop.id, at: s.arrive, remindAt: s.arrive - travel - LEAD_STOP, name: s.stop.name, time: fromMinutes(s.arrive), travel: s.legBefore ? travel : null, isBooking: false };
        }),
        ...bookings.filter((b) => b.date === date && b.time).map((b) => (
            { key: b.id, at: toMinutes(b.time), remindAt: toMinutes(b.time) - LEAD_BOOKING, name: b.title, time: b.time, travel: null, isBooking: true })),
    ].filter((e) => e.at > minute).sort((a, b) => a.at - b.at);

    const due = events.filter((e) => minute >= e.remindAt);
    const dueKey = due.map((e) => `${e.key}@${e.time}`).join('|');
    useEffect(() => {
        if (!trip) return;
        for (const e of due) {
            const flag = `tg.trip.${trip.id}.told.${date}.${e.key}.${e.time}`;
            if (localStorage.getItem(flag)) continue;
            localStorage.setItem(flag, '1');
            void notify(...text(e), e.key);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dueKey, trip?.id]);

    return events[0] ?? null;
}
