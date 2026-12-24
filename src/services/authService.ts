import {
    signInWithPopup,
    signOut,
    onAuthStateChanged,
    type User
} from 'firebase/auth';
import { auth, clearLocalData, flushWrites, googleProvider } from './firebase';

export const loginWithGoogle = async () => {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        return result.user;
    } catch (error) {
        console.error('Google login error:', error);
        throw error;
    }
};

export const logout = async () => {
    try {
        // Vouchers are cached for offline use, so signing out must not leave them on a shared device.
        // If edits are still waiting for a signal, keep the cache: clearing it would lose them.
        const synced = await flushWrites();
        await signOut(auth);
        if (!synced) return;
        Object.keys(localStorage).filter((k) => k.startsWith('tg.trip.')).forEach((k) => localStorage.removeItem(k));
        await clearLocalData().catch(() => undefined); // another tab is still using it
        window.location.assign('/');
    } catch (error) {
        console.error('Logout error:', error);
        throw error;
    }
};

export const subscribeToAuthChanges = (callback: (user: User | null) => void) => {
    return onAuthStateChanged(auth, callback);
};
