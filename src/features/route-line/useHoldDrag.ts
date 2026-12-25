import { useCallback, useEffect, useRef } from 'react';

const HOLD_MS = 280;
/** Finger wobble allowed while holding; more than this is a scroll. */
const SLOP = 8;
const EDGE = 90;

/** `index` counts the other stations of the target segment that sit above the drop. */
export type MoveStation = (key: string, segmentKey: string, index: number) => void;

/**
 * Drag a station by its grip, or press and hold anywhere on it (mouse: just drag). Rows are found through
 * `data-key` / `data-seg`, and styled directly so a drag doesn't re-render the line.
 */
export function useHoldDrag(onMove?: MoveStation) {
    const listRef = useRef<HTMLOListElement>(null);
    const moveRef = useRef(onMove);
    const dragging = useRef(false);
    const cleanup = useRef<(() => void) | null>(null);
    useEffect(() => { moveRef.current = onMove; });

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
        if (!moveRef.current || !list || !row || e.button !== 0 || !e.isPrimary) return;
        if (target.closest('.rl-actions, a')) return;
        cleanup.current?.();

        const id = e.pointerId;
        // the grip drags at once; elsewhere a finger has to hold first, so swipes still scroll
        const touch = e.pointerType === 'touch' && !target.closest('.rl-grip');
        const startX = e.clientX;
        const startY = e.clientY;
        const startScroll = window.scrollY;
        let y = startY;
        let drop: { segment: string; index: number } | null = null;
        let frame = 0;

        const clearMarks = () => list.querySelectorAll('.is-drop-before, .is-drop-after')
            .forEach((n) => n.classList.remove('is-drop-before', 'is-drop-after'));

        const update = () => {
            row.style.transform = `translateY(${y - startY + window.scrollY - startScroll}px)`;
            const segments = [...list.querySelectorAll<HTMLElement>('[data-seg]')];
            const segment = [...segments].reverse().find((s) => s.getBoundingClientRect().top <= y) ?? segments[0];
            if (!segment) return;
            const others = [...segment.querySelectorAll<HTMLElement>('[data-key]')].filter((n) => n !== row);
            const index = others.filter((n) => { const r = n.getBoundingClientRect(); return r.top + r.height / 2 < y; }).length;
            drop = { segment: segment.dataset.seg!, index };
            clearMarks();
            if (others[index]) others[index].classList.add('is-drop-before');
            else others[others.length - 1]?.classList.add('is-drop-after');
        };

        const autoScroll = () => {
            const speed = y < EDGE ? y - EDGE : y > window.innerHeight - EDGE ? y - (window.innerHeight - EDGE) : 0;
            if (speed) { window.scrollBy(0, speed / 5); update(); }
            frame = requestAnimationFrame(autoScroll);
        };

        const start = () => {
            dragging.current = true;
            list.classList.add('rl--dragging');
            row.classList.add('is-lifted');
            window.getSelection()?.removeAllRanges();
            navigator.vibrate?.(15);
            update();
            frame = requestAnimationFrame(autoScroll);
        };
        const timer = touch ? window.setTimeout(start, HOLD_MS) : 0;

        const stop = () => {
            clearTimeout(timer);
            cancelAnimationFrame(frame);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', stop);
            window.removeEventListener('keydown', key);
            list.classList.remove('rl--dragging');
            row.classList.remove('is-lifted');
            row.style.transform = '';
            clearMarks();
            dragging.current = false;
            cleanup.current = null;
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
            const moved = dragging.current;
            const target = drop;
            stop();
            if (!moved) return;
            // the release would otherwise open the station's details
            const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
            window.addEventListener('click', swallow, { capture: true, once: true });
            setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
            if (target && Math.abs(y - startY) > SLOP) moveRef.current?.(row.dataset.key!, target.segment, target.index);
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
