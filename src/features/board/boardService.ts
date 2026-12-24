import {
    arrayRemove, arrayUnion, Bytes, collection, deleteDoc, doc, getDocs, onSnapshot, query, setDoc, updateDoc, where, writeBatch,
    type DocumentData, type FirestoreError, type WriteBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../../services/firebase';
import type { BookingDraft, Trip, TripExpense, TripFile, TripStop } from './model';

export type StopDraft = Omit<TripStop, 'id'>;
export type Sub = 'stops' | 'bookings' | 'files' | 'expenses';

const trips = () => collection(db, 'trips');
const tripRef = (id: string) => doc(db, 'trips', id);
const subCol = (tripId: string, sub: Sub) => collection(db, 'trips', tripId, sub);
const subRef = (tripId: string, sub: Sub, id: string) => doc(db, 'trips', tripId, sub, id);

const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Firestore only resolves a write once the server has it, which offline is "later".
 * The local copy changes at once, so screens wait briefly for a rejection and move on.
 */
export function written(write: Promise<unknown>): Promise<void> {
    return Promise.race([
        write.then(() => undefined),
        new Promise<void>((resolve) => { setTimeout(resolve, navigator.onLine ? 4000 : 0); }),
    ]);
}

export const emptyStop = (day: number, order: number, name: string): StopDraft => ({
    day, order, name, address: '', location: null, placeId: '', stay: 60, start: null, legMode: null,
    hours: null, hoursSource: null, hoursAt: null, website: '', note: '', checkedFor: null,
});

const LIMIT = 450; // Firestore allows 500 writes per batch

async function inBatches<T>(items: T[], add: (batch: WriteBatch, item: T) => void) {
    for (let i = 0; i < items.length; i += LIMIT) {
        const batch = writeBatch(db);
        items.slice(i, i + LIMIT).forEach((item) => add(batch, item));
        await written(batch.commit());
    }
}

export interface NewTrip {
    title: string; startDate: string; days: number; location?: Trip['location']; dayStart?: string; stops?: StopDraft[];
}

export async function createTrip(user: User, input: NewTrip): Promise<string> {
    const ref = doc(trips());
    const trip: Omit<Trip, 'id'> = {
        ownerId: user.uid,
        title: input.title,
        startDate: input.startDate,
        days: input.days,
        dayStart: input.dayStart || '09:00',
        mode: 'auto',
        currency: 'TWD',
        location: input.location ?? null,
        memberIds: [user.uid],
        members: { [user.uid]: { name: user.displayName || user.email?.split('@')[0] || '?', photo: user.photoURL } },
        guests: {},
        inviteCode: newCode(),
    };
    await written(setDoc(ref, trip));
    await inBatches(input.stops ?? [], (b, s) => b.set(doc(subCol(ref.id, 'stops')), s));
    return ref.id;
}

export const updateTrip = (id: string, patch: Partial<Omit<Trip, 'id'>> | DocumentData) => updateDoc(tripRef(id), patch);

/** Rejects with permission-denied when the code is wrong or was reset. */
export const joinTrip = (user: User, tripId: string, code: string) => updateDoc(tripRef(tripId), {
    memberIds: arrayUnion(user.uid),
    [`members.${user.uid}`]: { name: user.displayName || user.email?.split('@')[0] || '?', photo: user.photoURL, code },
});

export const leaveTrip = (tripId: string, uid: string) => updateTrip(tripId, { memberIds: arrayRemove(uid) });

/** Also resets the invite, or the old link would let them straight back in. */
export const removeMember = (tripId: string, uid: string) => updateTrip(tripId, { memberIds: arrayRemove(uid), inviteCode: newCode() });
export const resetInvite = (tripId: string) => updateTrip(tripId, { inviteCode: newCode() });

export async function deleteTrip(tripId: string) {
    // The rules look at the trip to authorise its contents, so it has to go last.
    for (const sub of ['stops', 'bookings', 'files', 'expenses'] as Sub[]) {
        const snap = await getDocs(subCol(tripId, sub));
        await inBatches(snap.docs, (b, d) => b.delete(d.ref));
    }
    await written(deleteDoc(tripRef(tripId)));
}

export const addDocTo = (tripId: string, sub: Sub, data: DocumentData) => {
    const ref = doc(subCol(tripId, sub));
    return { id: ref.id, done: setDoc(ref, data) };
};
export const updateDocIn = (tripId: string, sub: Sub, id: string, patch: DocumentData) => updateDoc(subRef(tripId, sub, id), patch);
export const deleteDocIn = (tripId: string, sub: Sub, id: string) => deleteDoc(subRef(tripId, sub, id));

export function reorderStops(tripId: string, ordered: TripStop[]) {
    const batch = writeBatch(db);
    ordered.forEach((s, i) => {
        const order = (i + 1) * 1000;
        if (s.order !== order) batch.update(subRef(tripId, 'stops', s.id), { order });
    });
    return batch.commit();
}

/** Shortening a trip pulls stops from the removed days onto the last one instead of hiding them. */
export function setTripShape(trip: Trip, patch: Partial<Trip>, stops: TripStop[]) {
    const batch = writeBatch(db);
    batch.update(tripRef(trip.id), patch);
    const days = patch.days ?? trip.days;
    stops.filter((s) => s.day > days).forEach((s) => {
        batch.update(subRef(trip.id, 'stops', s.id), { day: days, order: s.day * 1_000_000 + s.order });
    });
    return batch.commit();
}

export function saveBooking(tripId: string, id: string | null, data: BookingDraft, files: Omit<TripFile, 'id' | 'bookingId'>[]) {
    const ref = id ? subRef(tripId, 'bookings', id) : doc(subCol(tripId, 'bookings'));
    const writes = [setDoc(ref, data)];
    // One write each: together they could pass the 10 MB request limit.
    files.forEach((f) => writes.push(setDoc(doc(subCol(tripId, 'files')), { ...f, bookingId: ref.id })));
    return Promise.all(writes);
}

export function deleteBooking(tripId: string, id: string, files: TripFile[]) {
    const batch = writeBatch(db);
    batch.delete(subRef(tripId, 'bookings', id));
    files.filter((f) => f.bookingId === id).forEach((f) => batch.delete(subRef(tripId, 'files', f.id)));
    return batch.commit();
}

export const toBytes = (u: Uint8Array) => Bytes.fromUint8Array(u);

export type NewExpense = Omit<TripExpense, 'id'>;

// ---------- live reads ----------
export interface SnapMeta { fromCache: boolean; pending: boolean }

export function watchTrip(id: string, onData: (trip: Trip | null, meta: SnapMeta) => void, onError: (e: FirestoreError) => void) {
    return onSnapshot(tripRef(id), { includeMetadataChanges: true }, (s) => onData(
        s.exists() ? ({ id: s.id, ...s.data() } as Trip) : null,
        { fromCache: s.metadata.fromCache, pending: s.metadata.hasPendingWrites },
    ), onError);
}

export function watchSub<T>(tripId: string, sub: Sub, onData: (rows: T[], meta: SnapMeta) => void, onError: (e: FirestoreError) => void) {
    return onSnapshot(subCol(tripId, sub), { includeMetadataChanges: true }, (s) => onData(
        s.docs.map((d) => ({ id: d.id, ...d.data() }) as T),
        { fromCache: s.metadata.fromCache, pending: s.metadata.hasPendingWrites },
    ), onError);
}

export function watchMyTrips(uid: string, onData: (trips: Trip[]) => void, onError: () => void) {
    return onSnapshot(query(trips(), where('memberIds', 'array-contains', uid)), (s) => onData(
        s.docs.map((d) => ({ id: d.id, ...d.data() }) as Trip).sort((a, b) => (a.startDate < b.startDate ? 1 : -1)),
    ), onError);
}
