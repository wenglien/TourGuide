import { toBytes } from './boardService';
import type { TripFile } from './model';

export type NewFile = Omit<TripFile, 'id' | 'bookingId'>;
/** A Firestore document holds 1 MiB. */
const MAX = 950_000;
/** Files come from other people too: only types that can't run script are ever stored or opened. */
export const SAFE_MIME = ['image/jpeg', 'application/pdf'];

/** Photos become JPEGs small enough to keep on the device; PDFs are stored as they are. Null: wrong type or too big. */
export async function toAttachment(file: Blob, name: string): Promise<NewFile | null> {
    if (file.type === 'application/pdf') {
        return file.size <= MAX ? { name, mime: file.type, data: toBytes(new Uint8Array(await file.arrayBuffer())) } : null;
    }
    if (!file.type.startsWith('image/')) return null;
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) return null;
    for (const [side, quality] of [[2000, 0.85], [1600, 0.75], [1200, 0.65]] as const) {
        const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k) });
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff'; // transparent PNGs would turn black
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((done) => { canvas.toBlob(done, 'image/jpeg', quality); });
        if (blob && blob.size <= MAX) return { name, mime: 'image/jpeg', data: toBytes(new Uint8Array(await blob.arrayBuffer())) };
    }
    return null;
}

export const safeUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : '');
