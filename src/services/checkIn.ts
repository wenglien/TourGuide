import { logActivity, saveCheckIn } from './dbService';
import { compressImage, uploadPhoto } from './storageService';
import type { TrailPlace } from '../lib/itinerary';
import type { ToastTone } from '../ui/feedbackContext';

/** Stores a stamp with its optional photo. A failed photo doesn't lose the stamp. */
export async function submitCheckIn(
    uid: string,
    place: TrailPlace,
    data: { note: string; rating: number; photo: File | null },
    onProgress: (n: number) => void,
    t: (key: string, params?: Record<string, string | number>) => string,
    toast: (message: string, tone?: ToastTone) => void,
): Promise<boolean> {
    let photoURL: string | undefined;
    if (data.photo) {
        try {
            onProgress(10);
            const compressed = await compressImage(data.photo);
            onProgress(30);
            photoURL = await uploadPhoto(compressed, uid, 'checkins', (p) => onProgress(30 + p * 0.7));
            onProgress(100);
        } catch {
            onProgress(0);
            toast(t('checkin.photo.failed'), 'error');
        }
    }
    try {
        await saveCheckIn({
            userId: uid,
            placeName: place.name,
            placeAddress: place.address || '',
            note: data.note,
            rating: data.rating,
            // Firestore rejects undefined, so leave out what we don't have
            ...(place.location ? { location: place.location } : {}),
            ...(photoURL ? { photo: photoURL } : {}),
        });
        logActivity(uid, { type: 'checkin', title: t('checkin.title'), message: t('checkin.success.message', { name: place.name }) });
        toast(t('plan2.toast.stamped', { name: place.name }));
        return true;
    } catch {
        toast(t('checkin.failed'), 'error');
        return false;
    }
}
