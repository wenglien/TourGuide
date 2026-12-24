import { useEffect, useState } from 'react';
import { watchMyTrips } from './boardService';
import type { Trip } from './model';

export function useMyTrips(uid: string | undefined): Trip[] {
    const [state, setState] = useState<{ uid?: string; trips: Trip[] }>({ trips: [] });
    useEffect(() => (uid ? watchMyTrips(uid, (trips) => setState({ uid, trips }), () => undefined) : undefined), [uid]);
    return state.uid === uid ? state.trips : [];
}
