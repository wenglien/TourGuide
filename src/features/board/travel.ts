import { useCallback, useEffect, useMemo, useState } from 'react';
import { getDistanceMatrix } from '../../services/googleMaps';
import type { MapsState } from '../../services/googleReady';
import { km, type Leg } from './logic/schedule';
import { TRAVEL_MODES, type LatLng, type TravelMode, type Trip, type TripStop } from './model';

/*
 * Travel times between stops. Google's answers are kept on the device, so a trip opened
 * without a signal still has them; anything missing is estimated from the distance and marked as such.
 */
type Options = Record<TravelMode, { minutes: number; estimated: boolean } | null>;

const STORE = 'tg.legs';
const KEEP_MS = 60 * 86_400_000;
const WALK_MAX = 20;
const GOOGLE = { walk: 'WALKING', transit: 'TRANSIT', drive: 'DRIVING' } as const;

/** Minutes, or null when Google says there is no such route. */
type Cache = Record<string, { m: number | null; t: number }>;

function load(): Cache {
    try {
        const all = JSON.parse(localStorage.getItem(STORE) || '{}') as Cache;
        return Object.fromEntries(Object.entries(all).filter(([, v]) => Date.now() - v.t < KEEP_MS));
    } catch { return {}; }
}

const point = (p: LatLng) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
const keyOf = (a: LatLng, b: LatLng, mode: TravelMode) => `${point(a)}>${point(b)}|${mode}`;

function estimate(a: LatLng, b: LatLng, mode: TravelMode): number {
    const road = km(a, b) * 1.3; // streets aren't straight lines
    const minutes = mode === 'walk' ? (road / 4.6) * 60 : mode === 'transit' ? 10 + (road / 18) * 60 : 4 + (road / 24) * 60;
    return Math.max(1, Math.round(minutes));
}

export function useTravel(trip: Trip | null, pairs: [TripStop, TripStop][], date: string, maps: MapsState) {
    const [cache, setCache] = useState<Cache>(load);
    const wanted = useMemo(() => pairs.flatMap(([a, b]) => (a.location && b.location
        ? TRAVEL_MODES.map((mode) => ({ key: keyOf(a.location!, b.location!, mode), a: a.location!, b: b.location!, mode })) : [])), [pairs]);
    const wantedKey = wanted.map((w) => w.key).join(';');

    useEffect(() => {
        if (maps !== 'ready' || !navigator.onLine) return;
        const missing = wanted.filter((w) => !(w.key in load()));
        if (!missing.length) return;
        let stop = false;
        const morning = new Date(`${date}T10:00:00`);
        const departure = morning.getTime() > Date.now() ? morning : undefined;
        (async () => {
            for (const w of missing) {
                if (stop) return;
                const got = await getDistanceMatrix(w.a, w.b, GOOGLE[w.mode], departure).catch(() => null);
                if (stop) return;
                // A failed lookup may be a hiccup: keep the estimate for now and try again next visit.
                if (!got) continue;
                const next = { ...load(), [w.key]: { m: Math.max(1, Math.round(got.duration / 60)), t: Date.now() } };
                try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* storage full: this session only */ }
                setCache((c) => ({ ...c, [w.key]: next[w.key] }));
            }
        })();
        return () => { stop = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wantedKey, maps, date]);

    const options = useCallback((a: TripStop, b: TripStop): Options | null => {
        if (!a.location || !b.location) return null;
        const from = a.location;
        const to = b.location;
        const one = (mode: TravelMode) => {
            const hit = cache[keyOf(from, to, mode)];
            return hit?.m ? { minutes: hit.m, estimated: false } : { minutes: estimate(from, to, mode), estimated: true };
        };
        return { walk: one('walk'), transit: one('transit'), drive: one('drive') };
    }, [cache]);

    const tripMode = trip?.mode ?? 'auto';
    const leg = useCallback((a: TripStop, b: TripStop): Leg | null => {
        const all = options(a, b);
        if (!all) return null;
        const mode = b.legMode ?? (tripMode !== 'auto' ? tripMode : all.walk!.minutes <= WALK_MAX ? 'walk' : 'transit');
        return { mode, ...all[mode]! };
    }, [options, tripMode]);

    return { options, leg };
}
