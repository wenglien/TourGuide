import type { Bytes } from 'firebase/firestore';

export interface LatLng { lat: number; lng: number }

export type TravelMode = 'walk' | 'transit' | 'drive';
export const TRAVEL_MODES: TravelMode[] = ['walk', 'transit', 'drive'];

export interface Person { name: string; photo?: string | null; code?: string }

/** trips/{id} */
export interface Trip {
    id: string;
    ownerId: string;
    title: string;
    startDate: string;
    days: number;
    dayStart: string;
    mode: 'auto' | TravelMode;
    currency: string;
    location: LatLng | null;
    /** Who can open the trip right now. */
    memberIds: string[];
    /** Everyone who ever joined, so old expenses keep their names. */
    members: Record<string, Person>;
    /** People who split costs but don't use the app. */
    guests: Record<string, { name: string }>;
    inviteCode: string;
}

/** One opening period. Minutes since midnight of weekday `d` (0 = Sunday); `c` passes 1440 when it closes after midnight. */
export interface OpenPeriod { d: number; o: number; c: number }

/** trips/{id}/stops/{id} */
export interface TripStop {
    id: string;
    day: number;
    order: number;
    name: string;
    address: string;
    location: LatLng | null;
    placeId: string;
    /** Minutes. */
    stay: number;
    /** A fixed start ("we have a 14:00 slot"); null lets it follow the previous stop. */
    start: string | null;
    /** How to get here from the previous stop; null follows the trip's setting. */
    legMode: TravelMode | null;
    hours: OpenPeriod[] | null;
    hoursSource: 'google' | 'manual' | null;
    hoursAt: string | null;
    website: string;
    note: string;
    /** The visit date someone confirmed on the official site. Moving the stop to another day voids it. */
    checkedFor: string | null;
}

export type BookingType = 'flight' | 'stay' | 'train' | 'ticket' | 'food' | 'other';
export const BOOKING_TYPES: BookingType[] = ['flight', 'stay', 'train', 'ticket', 'food', 'other'];

/** trips/{id}/bookings/{id} */
export interface Booking {
    id: string;
    type: BookingType;
    title: string;
    ref: string;
    date: string;
    time: string;
    endDate: string;
    endTime: string;
    place: string;
    url: string;
    note: string;
}
export type BookingDraft = Omit<Booking, 'id'>;
export const emptyBooking = (): BookingDraft => ({
    type: 'other', title: '', ref: '', date: '', time: '', endDate: '', endTime: '', place: '', url: '', note: '',
});

/** trips/{id}/files/{id}. Kept in Firestore, not Storage, so the offline cache covers them. */
export interface TripFile { id: string; bookingId: string; name: string; mime: string; data: Bytes }

export type ExpenseType = 'food' | 'transport' | 'stay' | 'activity' | 'shopping' | 'other';
export const EXPENSE_TYPES: ExpenseType[] = ['food', 'transport', 'stay', 'activity', 'shopping', 'other'];

/** trips/{id}/expenses/{id} */
export interface TripExpense {
    id: string;
    /** 'payback' settles a debt and never counts as spending. */
    kind: 'spend' | 'payback';
    type: ExpenseType;
    title: string;
    amount: number;
    currency: string;
    /** 1 unit of `currency` in the trip's currency. */
    rate: number;
    date: string;
    paidBy: string;
    splitWith: string[];
}
