import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
    clearIndexedDbPersistence, connectFirestoreEmulator, initializeFirestore, persistentLocalCache,
    persistentMultipleTabManager, terminate, waitForPendingWrites,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
// Trips stay readable (and editable) without a signal: reads come from IndexedDB, writes queue until it's back.
// Falls back to memory on its own where IndexedDB is unavailable (private windows).
export const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: 100 * 1024 * 1024 }),
});
export const storage = getStorage(app);

if (import.meta.env.VITE_FIREBASE_EMULATORS === '1') {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

const within = (work: Promise<unknown>, ms: number) => Promise.race([
    work.then(() => true, () => false),
    new Promise<boolean>((resolve) => { setTimeout(() => resolve(false), ms); }),
]);

/** True once every offline edit has reached the server; false if that doesn't happen soon. */
export const flushWrites = () => within(waitForPendingWrites(db), 4000);

/** Removes cached trips and vouchers from this device. The page must reload afterwards. */
export async function clearLocalData() {
    await terminate(db);
    await clearIndexedDbPersistence(db);
}

// Firebase Cloud Messaging requires Service Worker support + HTTPS context.
// Lazily initialise to avoid crashing in preview / sandboxed environments.
export const getMessagingInstance = async () => {
    try {
        if (typeof window === 'undefined') return null;
        if (!('serviceWorker' in navigator)) return null;
        const { getMessaging } = await import('firebase/messaging');
        return getMessaging(app);
    } catch {
        return null;
    }
};

export default app;
