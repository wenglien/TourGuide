import { useEffect, useState } from 'react';

export type MapsState = 'loading' | 'ready' | 'failed';

const isReady = () => Boolean(window.google?.maps?.places && window.google.maps.Map);

/** The Maps script loads async (index.html), so components must wait for it. */
export function useGoogleMaps(): MapsState {
    const [state, setState] = useState<MapsState>(() => (isReady() ? 'ready' : 'loading'));
    useEffect(() => {
        if (state !== 'loading') return;
        const give = Date.now() + (navigator.onLine ? 15_000 : 1_000);
        const timer = setInterval(() => {
            if (isReady()) setState('ready');
            else if (Date.now() > give) setState('failed');
        }, 150);
        return () => clearInterval(timer);
    }, [state]);
    return state;
}
