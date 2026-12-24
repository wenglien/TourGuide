// Needs the emulator: npm run test:rules
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';

const CODE = 'a'.repeat(32);
let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid).firestore();
const join = (uid: string, code: string) => updateDoc(doc(as(uid), 'trips/t'), { memberIds: arrayUnion(uid), [`members.${uid}`]: { name: uid, code } });
const trip = (db: ReturnType<typeof as>) => doc(db, 'trips/t');

beforeAll(async () => {
    env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules: readFileSync('config/firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
    await env.clearFirestore();
    await setDoc(trip(as('ann')), { ownerId: 'ann', memberIds: ['ann'], members: { ann: { name: 'ann' } }, title: 'x', inviteCode: CODE });
});

describe('trips', () => {
    it('hides a trip and its contents from outsiders', async () => {
        await assertFails(getDoc(trip(as('eve'))));
        await assertFails(getDocs(collection(as('eve'), 'trips/t/bookings')));
        await assertFails(setDoc(doc(as('eve'), 'trips/t/stops/s'), { name: 'x' }));
        await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'trips/t')));
        await assertFails(getDocs(collection(as('eve'), 'trips')));
    });
    it('lets someone join only with the current code', async () => {
        await assertFails(join('bob', 'b'.repeat(32)));
        await assertSucceeds(join('bob', CODE));
        await assertSucceeds(getDoc(trip(as('bob'))));
        await assertSucceeds(setDoc(doc(as('bob'), 'trips/t/stops/s'), { name: 'x' }));
        await assertSucceeds(getDocs(query(collection(as('bob'), 'trips'), where('memberIds', 'array-contains', 'bob'))));
        // Bob's stored proof must not let anyone else in
        await assertFails(updateDoc(trip(as('eve')), { memberIds: arrayUnion('eve') }));
        await assertFails(updateDoc(trip(as('eve')), { memberIds: arrayUnion('eve'), 'members.eve': { name: 'eve' } }));
    });
    it('joining cannot smuggle in other changes', async () => {
        await assertFails(updateDoc(trip(as('eve')), { memberIds: arrayUnion('eve'), 'members.eve': { code: CODE }, title: 'mine' }));
        await assertFails(updateDoc(trip(as('eve')), { memberIds: arrayUnion('eve'), 'members.eve': { code: CODE }, 'members.ann': { name: 'z' } }));
        await assertFails(updateDoc(trip(as('eve')), { memberIds: ['eve'], 'members.eve': { code: CODE } }));
    });
    it('members can edit and leave, not take over', async () => {
        await join('bob', CODE);
        await assertSucceeds(updateDoc(trip(as('bob')), { title: 'y' }));
        await assertFails(updateDoc(trip(as('bob')), { ownerId: 'bob' }));
        await assertFails(updateDoc(trip(as('bob')), { memberIds: ['bob'] }));
        await assertFails(updateDoc(trip(as('bob')), { memberIds: arrayUnion('eve') }));
        await assertFails(updateDoc(trip(as('bob')), { inviteCode: 'c'.repeat(32) }));
        await assertFails(deleteDoc(trip(as('bob'))));
        await assertSucceeds(updateDoc(trip(as('bob')), { memberIds: ['ann'] }));
        await assertFails(getDoc(trip(as('bob'))));
    });
    it('a removed member cannot use the old code', async () => {
        await join('bob', CODE);
        await assertSucceeds(updateDoc(trip(as('ann')), { memberIds: ['ann'], inviteCode: 'c'.repeat(32) }));
        await assertFails(join('bob', CODE));
        await assertSucceeds(deleteDoc(trip(as('ann'))));
    });
});

describe('single-user data', () => {
    it('keeps itineraries private unless shared', async () => {
        await setDoc(doc(as('ann'), 'saved_itineraries/p'), { userId: 'ann' });
        await setDoc(doc(as('ann'), 'saved_itineraries/s'), { userId: 'ann', isPublic: true });
        const guest = env.unauthenticatedContext().firestore();
        await assertFails(getDoc(doc(guest, 'saved_itineraries/p')));
        await assertSucceeds(getDoc(doc(guest, 'saved_itineraries/s')));
        await assertSucceeds(getDoc(doc(guest, 'saved_itineraries/missing')));
        await assertSucceeds(getDocs(query(collection(as('ann'), 'saved_itineraries'), where('userId', '==', 'ann'))));
        await assertFails(getDocs(collection(as('eve'), 'saved_itineraries')));
        await assertFails(updateDoc(doc(as('eve'), 'saved_itineraries/s'), { city: 'x' }));
    });
    it('scopes expenses, check-ins and activity to their owner', async () => {
        for (const c of ['expenses', 'check_ins', 'activity_logs']) {
            await assertSucceeds(setDoc(doc(as('ann'), `${c}/1`), { userId: 'ann', itineraryId: 'i' }));
            await assertFails(setDoc(doc(as('eve'), `${c}/2`), { userId: 'ann' }));
            await assertFails(getDoc(doc(as('eve'), `${c}/1`)));
        }
        await assertSucceeds(getDocs(query(collection(as('ann'), 'expenses'), where('itineraryId', '==', 'i'), where('userId', '==', 'ann'))));
    });
});
