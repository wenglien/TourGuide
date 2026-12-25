import { useCallback, useEffect, useRef } from 'react';
import { popCoin, sparkle } from '../../ui/fxStore';

const HOLD_MS = 280;
/** Finger wobble allowed while holding; more than this is a scroll. */
const SLOP = 8;
const EDGE = 90;

/** `index` counts the other stations of the target segment that sit above the drop. */
export type MoveStation = (key: string, segmentKey: string, index: number) => void;

interface Row { el: HTMLElement; top: number; bottom: number; station: boolean; leg: boolean; segment: number }
interface Drop { segment: number; index: number; /** First row that moves down to make room. */ at: number; top: number }

/** Where everything sat when the drag began, in page coordinates. Rows only move by transform, so it stays true. */
function measure(list: HTMLElement) {
    const segments = [...list.querySelectorAll<HTMLElement>('[data-seg]')];
    const rows: Row[] = segments.flatMap((seg, segment) => [...seg.querySelectorAll<HTMLElement>('.rl-row')].map((el) => {
        const r = el.getBoundingClientRect();
        return {
            el, segment, top: r.top + window.scrollY, bottom: r.bottom + window.scrollY,
            station: 'key' in el.dataset, leg: el.classList.contains('rl-row--leg'),
        };
    }));
    return { segments, rows, tops: segments.map((s) => s.getBoundingClientRect().top + window.scrollY) };
}

/**
 * Drag a station by its grip, or press and hold anywhere on it (mouse: just drag).
 * The others step aside to leave a landing slot. Everything is styled directly,
 * so a drag doesn't re-render the line.
 */
export function useHoldDrag(onMove: MoveStation | undefined, slotLabel: (position: number) => string) {
    const listRef = useRef<HTMLOListElement>(null);
    const latest = useRef({ onMove, slotLabel });
    const dragging = useRef(false);
    const cleanup = useRef<(() => void) | null>(null);
    useEffect(() => { latest.current = { onMove, slotLabel }; });

    useEffect(() => {
        const list = listRef.current;
        // Must be registered before the touch starts, or the browser scrolls anyway.
        const block = (e: Event) => { if (dragging.current) e.preventDefault(); };
        list?.addEventListener('touchmove', block, { passive: false });
        list?.addEventListener('contextmenu', block);
        return () => {
            list?.removeEventListener('touchmove', block);
            list?.removeEventListener('contextmenu', block);
            cleanup.current?.();
        };
    }, []);

    const onPointerDown = useCallback((e: React.PointerEvent) => {
        const list = listRef.current;
        const target = e.target as HTMLElement;
        const row = target.closest<HTMLElement>('[data-key]');
        if (!latest.current.onMove || !list || !row || e.button !== 0 || !e.isPrimary) return;
        if (target.closest('.rl-actions, a')) return;
        cleanup.current?.();

        const id = e.pointerId;
        // the grip drags at once; elsewhere a finger has to hold first, so swipes still scroll
        const touch = e.pointerType === 'touch' && !target.closest('.rl-grip');
        const startX = e.clientX;
        const startY = e.clientY;
        const startPage = startY + window.scrollY;
        let y = startY;
        let frame = 0;
        let settle = 0;
        let observer: MutationObserver | null = null;
        let layout: ReturnType<typeof measure> | null = null;
        let self = -1;
        let height = 0;
        let origin: Drop | null = null;
        let drop: Drop | null = null;
        let slot: HTMLDivElement | null = null;

        /** The landing place for a page position, judged on the layout as it was. */
        const find = (pageY: number): Drop => {
            const { rows, tops } = layout!;
            const segment = Math.max(0, tops.reduce((found, top, i) => (top <= pageY ? i : found), 0));
            const others = rows.map((r, i) => ({ ...r, i })).filter((r) => r.segment === segment && r.station && r.i !== self);
            const index = others.filter((r) => (r.top + r.bottom) / 2 < pageY).length;
            let at: number;
            if (others[index]) {
                // the travel line above a station belongs to it
                at = rows[others[index].i - 1]?.leg ? others[index].i - 1 : others[index].i;
            } else {
                const last = others[others.length - 1]?.i ?? rows.findIndex((r) => r.segment === segment);
                at = last + 1;
            }
            if (at === self) at += 1; // landing where it came from
            const before = rows[at - 1] && at - 1 !== self ? rows[at - 1] : rows[at - 2];
            const top = (before?.bottom ?? rows[0].top) - (at - 1 > self ? height : 0);
            return { segment, index, at, top };
        };

        const place = (next: Drop) => {
            drop = next;
            const { rows, segments } = layout!;
            rows.forEach((r, i) => {
                if (i === self) return;
                const shift = (i > self ? -height : 0) + (i >= next.at ? height : 0);
                r.el.style.transform = shift ? `translateY(${shift}px)` : '';
            });
            // both take the colour of the part of the day they're over
            slot!.dataset.slot = row.dataset.slot = segments[next.segment].dataset.slot;
            slot!.style.top = `${next.top - list.getBoundingClientRect().top - window.scrollY}px`;
            const position = rows.filter((r, i) => r.station && i !== self && i < next.at).length + 1;
            row.dataset.drop = latest.current.slotLabel(position);
        };

        const update = () => {
            const pageY = y + window.scrollY;
            row.style.transform = `translateY(${pageY - startPage}px)`;
            const next = find(pageY);
            if (next.at !== drop?.at || next.segment !== drop.segment) {
                place(next);
                navigator.vibrate?.(8);
            }
        };

        const autoScroll = () => {
            const speed = y < EDGE ? y - EDGE : y > window.innerHeight - EDGE ? y - (window.innerHeight - EDGE) : 0;
            if (speed) { window.scrollBy(0, speed / 5); update(); }
            frame = requestAnimationFrame(autoScroll);
        };

        const start = () => {
            dragging.current = true;
            list.classList.add('rl--dragging'); // first: it stops the animations that would skew the measuring
            layout = measure(list);
            self = layout.rows.findIndex((r) => r.el === row);
            height = layout.rows[self].bottom - layout.rows[self].top;
            slot = document.createElement('div');
            slot.className = 'rl-landing';
            slot.setAttribute('aria-hidden', 'true');
            slot.style.height = `${height}px`;
            list.append(slot);
            row.classList.add('is-lifted');
            window.getSelection()?.removeAllRanges();
            navigator.vibrate?.(15);
            origin = find((layout.rows[self].top + layout.rows[self].bottom) / 2);
            place(origin);
            const node = row.querySelector('.rl-node')?.getBoundingClientRect();
            if (node) sparkle(node.left + node.width / 2, node.top + node.height / 2);
            update();
            frame = requestAnimationFrame(autoScroll);
        };
        const timer = touch ? window.setTimeout(start, HOLD_MS) : 0;

        const release = () => {
            clearTimeout(timer);
            cancelAnimationFrame(frame);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', stop);
            window.removeEventListener('keydown', key);
            dragging.current = false;
        };
        const stop = () => {
            release();
            clearTimeout(settle);
            observer?.disconnect();
            list.classList.remove('rl--dragging');
            row.classList.remove('is-lifted');
            layout?.rows.forEach((r) => { r.el.style.transform = ''; });
            row.style.transform = '';
            delete row.dataset.slot;
            delete row.dataset.drop;
            slot?.remove();
            cleanup.current = null;
        };

        const land = () => {
            const rowKey = row.dataset.key!;
            stop();
            // a station that changed segment is a new element
            const landed = [...list.querySelectorAll<HTMLElement>('[data-key]')].find((n) => n.dataset.key === rowKey);
            if (!landed) return;
            landed.classList.add('is-landed');
            setTimeout(() => landed.classList.remove('is-landed'), 500);
            const node = landed.querySelector('.rl-node')?.getBoundingClientRect();
            if (node) popCoin(node.left + node.width / 2, node.top);
        };

        const move = (ev: PointerEvent) => {
            if (ev.pointerId !== id) return;
            y = ev.clientY;
            const far = Math.hypot(ev.clientX - startX, ev.clientY - startY) > SLOP;
            if (dragging.current) update();
            else if (far && touch) stop();
            else if (far) start();
        };
        const up = (ev: PointerEvent) => {
            if (ev.pointerId !== id) return;
            if (!dragging.current) { stop(); return; }
            // the release would otherwise open the station's details
            const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
            window.addEventListener('click', swallow, { capture: true, once: true });
            setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);

            if (!drop || (drop.segment === origin!.segment && drop.index === origin!.index)) { stop(); return; }
            // Hold the picture until the new order is in the page, or the old one would flash by.
            release();
            row.style.transform = `translateY(${drop.top - layout!.rows[self].top}px)`;
            observer = new MutationObserver(land);
            observer.observe(list, { childList: true, subtree: true });
            settle = window.setTimeout(stop, 400);
            latest.current.onMove?.(row.dataset.key!, layout!.segments[drop.segment].dataset.seg!, drop.index);
        };
        const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') stop(); };

        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', stop);
        window.addEventListener('keydown', key);
        cleanup.current = stop;
    }, []);

    return { listRef, onPointerDown };
}
