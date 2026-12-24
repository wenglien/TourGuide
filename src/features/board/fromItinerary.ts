import type { GeneratedItinerary, TravelPace } from '../../types';
import { placeAddress, resolveSlots, stayMinutes, type TrailPlace } from '../../lib/itinerary';
import { emptyStop, type StopDraft } from './boardService';
import { fromGooglePeriods } from './logic/schedule';
import type { TripStop } from './model';

type PlaceFacts = Pick<TripStop, 'address' | 'location' | 'placeId' | 'hours' | 'hoursSource' | 'hoursAt' | 'website'>;

export function factsOf(p: TrailPlace): PlaceFacts {
    const hours = fromGooglePeriods(p.openingHours?.periods);
    return {
        address: placeAddress(p),
        location: p.location && Number.isFinite(p.location.lat) ? { lat: p.location.lat, lng: p.location.lng } : null,
        placeId: p.place_id || '',
        hours,
        hoursSource: hours ? 'google' : null,
        hoursAt: hours ? new Date().toISOString().slice(0, 10) : null,
        website: p.website || '',
    };
}

/** Every day of a generated itinerary as board stops. The first stop of each slot keeps the slot's start. */
export function itineraryToStops(days: GeneratedItinerary[], pace: TravelPace, startTime?: string): StopDraft[] {
    return days.flatMap((day, d) => {
        let order = 0;
        return resolveSlots(day, pace, startTime).flatMap(({ trail, startTime: slotStart }) => trail.places.map((p, i) => ({
            ...emptyStop(d + 1, (order += 1000), p.name),
            ...factsOf(p),
            stay: stayMinutes(trail),
            start: i === 0 ? slotStart : null,
        })));
    });
}
