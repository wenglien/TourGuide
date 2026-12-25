import React, { useMemo, useState } from 'react';
import { ArrowUpDown, ListOrdered, MapPinPlus, Navigation, Stamp as StampIcon, TriangleAlert, Wand2 } from 'lucide-react';
import { AddressAutocomplete } from '../../components/map/AddressAutocomplete';
import { DraggablePlaceList } from '../../components/itinerary/DraggablePlaceList';
import { ItineraryMap } from '../../components/itinerary/ItineraryMap';
import { getPlaceDetails } from '../../services/googleMaps';
import type { MapsState } from '../../services/googleReady';
import { useLanguage } from '../../services/i18n';
import { submitCheckIn } from '../../services/checkIn';
import { useFeedback } from '../../ui/feedbackContext';
import { Segmented } from '../../ui/Segmented';
import { formatDuration, localToday, mapsDirectionsUrl, type TrailPlace } from '../../lib/itinerary';
import { fromMinutes } from '../../lib/clock';
import type { TimeOfDay } from '../../types';
import { CheckInSheet } from '../plan/CheckInSheet';
import { DayScrubber } from '../route-line/DayScrubber';
import { clockAt, focusIndex, linePosition, minutesNow, type Stop } from '../route-line/dayClock';
import { RouteLine, type Segment } from '../route-line/RouteLine';
import { addDocTo, deleteDocIn, emptyStop, reorderStops } from './boardService';
import { legText } from './exportBoard';
import { factsOf } from './fromItinerary';
import { HoursNote } from './HoursNote';
import { LegSheet, StopSheet } from './StopSheet';
import { dayDate } from './logic/dates';
import { detourKm, pathKm, shortestOrder, type TimedStop } from './logic/schedule';
import type { LatLng, Trip, TripStop } from './model';
import type { useTravel } from './travel';

const slotOf = (minute: number): TimeOfDay => (minute < 720 ? 'morning' : minute < 1020 ? 'afternoon' : minute < 1200 ? 'evening' : 'night');

const asPlace = (s: TripStop): TrailPlace => ({
    place_id: s.placeId, name: s.name, address: s.address, ...(s.location ? { location: s.location } : {}),
});

interface GeocodeResult { types?: string[]; formatted_address: string; address_components?: { long_name: string; types: string[] }[] }

/** The name at a tapped point: Google's nearest address, or nothing. */
async function reverseGeocode(at: LatLng): Promise<{ name: string; address: string } | null> {
    try {
        const { results } = await new window.google.maps.Geocoder().geocode({ location: at }) as { results?: GeocodeResult[] };
        const best = results?.find((r) => !r.types?.includes('plus_code')) ?? results?.[0];
        if (!best) return null;
        const part = best.address_components?.find((c) => c.types.some((x) => ['point_of_interest', 'premise', 'route', 'neighborhood', 'sublocality'].includes(x)));
        return { name: part?.long_name || best.formatted_address, address: best.formatted_address };
    } catch { return null; }
}

interface PlanTabProps {
    trip: Trip;
    day: number;
    onDay: (day: number) => void;
    stops: TripStop[];
    timed: TimedStop[];
    legOptions: ReturnType<typeof useTravel>['options'];
    maps: MapsState;
    online: boolean;
    uid: string;
    run: (write: Promise<unknown>) => void;
}

export const PlanTab: React.FC<PlanTabProps> = ({ trip, day, onDay, stops, timed, legOptions, maps, online, uid, run }) => {
    const { t } = useLanguage();
    const { toast, confirm } = useFeedback();
    const [view, setView] = useState<'line' | 'map'>('line');
    const [reordering, setReordering] = useState(false);
    const [query, setQuery] = useState('');
    const [adding, setAdding] = useState(false);
    const [openStop, setOpenStop] = useState<string | null>(null);
    const [openLeg, setOpenLeg] = useState<string | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [stampFor, setStampFor] = useState<TripStop | null>(null);
    const [stamped, setStamped] = useState<Set<string>>(new Set());
    const [clock, setClock] = useState<{ day: number; minute: number } | null>(null);

    const date = dayDate(trip.startDate, day);
    const isToday = date === localToday();
    const saved = detourKm(stops);

    const add = (name: string, facts: Partial<TripStop> = {}) => {
        const last = stops[stops.length - 1];
        const { id, done } = addDocTo(trip.id, 'stops', { ...emptyStop(day, (last?.order ?? 0) + 1000, name.slice(0, 120)), ...facts });
        run(done);
        setSelected(id);
        toast(t('board.stop.added', { name }));
    };

    const addPlace = async (placeId: string, name: string, at?: LatLng) => {
        setAdding(true);
        try {
            const place = await getPlaceDetails(placeId);
            if (place) add(place.name || name, factsOf(place));
            else add(name || t('board.stop.unnamed'), { location: at ?? null });
            setQuery('');
        } finally { setAdding(false); }
    };

    const pin = async (at: LatLng, placeId?: string) => {
        if (adding) return;
        if (placeId) { await addPlace(placeId, '', at); return; }
        setAdding(true);
        const found = await reverseGeocode(at);
        setAdding(false);
        add(found?.name ?? t('board.stop.unnamed'), { location: at, address: found?.address ?? '' });
    };

    const remove = async (stop: TripStop) => {
        const ok = await confirm({
            title: t('plan2.remove.title', { name: stop.name }), confirmLabel: t('plan2.remove.confirm'), cancelLabel: t('common.cancel'), danger: true,
        });
        if (ok) { setOpenStop(null); run(deleteDocIn(trip.id, 'stops', stop.id)); }
    };

    const clockStops = useMemo<Stop[]>(() => timed.map((x) => ({ name: x.stop.name, arrive: x.arrive, depart: x.depart, slot: slotOf(x.arrive) })), [timed]);
    const minute = clock?.day === day ? clock.minute : isToday ? minutesNow() : clockStops[0]?.arrive ?? 540;
    const state = clockAt(clockStops, minute);
    const tracking = isToday || clock?.day === day;

    const placed = stops.filter((s) => s.location);
    const mapPlaces = useMemo(() => placed.map((s) => {
        const x = timed.find((y) => y.stop.id === s.id);
        return { name: s.name, location: s.location!, address: s.address, timeSlot: x ? slotOf(x.arrive) : undefined };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [timed]);

    // Consecutive stops in the same part of the day share a coloured stretch of line.
    const segments: Segment[] = [];
    timed.forEach((x, i) => {
        const slot = slotOf(x.arrive);
        if (segments[segments.length - 1]?.slot !== slot) segments.push({ key: `${slot}-${i}`, slot, slotLabel: t(`slot.${slot}`), stations: [] });
        const { stop, legBefore } = x;
        segments[segments.length - 1].stations.push({
            key: stop.id,
            name: stop.name,
            time: fromMinutes(x.arrive),
            address: stop.address,
            active: selected === stop.id,
            stamped: stamped.has(stop.id),
            onSelect: () => { setSelected(stop.id); setOpenStop(stop.id); },
            legBefore: i === 0 ? undefined : (
                <button className="board-leg" onClick={() => setOpenLeg(stop.id)} disabled={!legBefore}>
                    {legBefore ? legText(legBefore, t) : t('board.leg.unknown')}
                </button>
            ),
            meta: (
                <span className="board-meta">
                    <span>{t('walk2.stay', { d: formatDuration(stop.stay, t) })}</span>
                    {stop.start && <span>{t('board.stop.fixed', { time: stop.start })}</span>}
                    {x.wait >= 15 && <span>{t('board.stop.wait', { d: formatDuration(x.wait, t) })}</span>}
                    {x.late > 0 && <span className="is-bad"><TriangleAlert size={13} aria-hidden="true" /> {t('board.stop.late', { n: x.late })}</span>}
                    <HoursNote timed={x} date={date} />
                </span>
            ),
            note: stop.note ? <span className="board-note">{stop.note}</span> : undefined,
            actions: (
                <>
                    <a className="btn btn-ghost btn-sm" href={mapsDirectionsUrl(asPlace(stop))} target="_blank" rel="noopener noreferrer">
                        <Navigation size={14} aria-hidden="true" /> {t('plan2.place.navigate')}
                    </a>
                    <button className="btn btn-ghost btn-sm" onClick={() => setStampFor(stop)}>
                        <StampIcon size={14} aria-hidden="true" /> {t('plan2.place.stamp')}
                    </button>
                </>
            ),
        });
    });

    const move = (key: string, segmentKey: string, index: number) => {
        const moved = stops.find((s) => s.id === key);
        const at = segments.findIndex((s) => s.key === segmentKey);
        if (!moved || at < 0) return;
        const before = segments.slice(0, at).flatMap((s) => s.stations).filter((s) => s.key !== key).length;
        const next = stops.filter((s) => s.id !== key);
        next.splice(before + index, 0, moved);
        run(reorderStops(trip.id, next));
    };

    const editing = stops.find((s) => s.id === openStop);
    const legIndex = stops.findIndex((s) => s.id === openLeg);
    const travel = timed.reduce((n, x) => n + (x.legBefore?.minutes ?? 0), 0);

    return (
        <>
            <div className={`result-toolbar ${trip.days > 1 ? '' : 'result-toolbar--toggle-only'}`}>
                {trip.days > 1 ? (
                    <div className="day-tabs" role="tablist" aria-label={t('plan2.days')}>
                        {Array.from({ length: trip.days }, (_, i) => i + 1).map((d) => (
                            <button key={d} role="tab" aria-selected={d === day} className="day-tab" onClick={() => { setReordering(false); onDay(d); }}>
                                <strong>{t('generator.day', { n: d })}</strong>
                                <small className="num">{dayDate(trip.startDate, d).slice(5)}</small>
                            </button>
                        ))}
                    </div>
                ) : <span />}
                <div className="result-view-toggle">
                    <Segmented label={t('plan2.view')} value={view} onChange={setView}
                        options={[{ value: 'line', label: t('plan2.view.line') }, { value: 'map', label: t('plan2.view.map') }]} />
                </div>
            </div>

            {saved > 0 && (
                <div className="notice board-detour">
                    <p><strong>{t('board.detour', { km: saved.toFixed(1) })}</strong> {t('board.detour.desc')}</p>
                    <button className="btn btn-secondary btn-sm" onClick={() => { run(reorderStops(trip.id, shortestOrder(stops))); toast(t('plan2.toast.optimized')); }}>
                        <Wand2 size={15} aria-hidden="true" /> {t('board.detour.fix')}
                    </button>
                </div>
            )}

            {clockStops.length > 0 && !reordering && (
                <div className="result-sticky">
                    <DayScrubber stops={clockStops} value={minute} showNow={isToday} className="result-scrub"
                        onChange={(m) => {
                            setClock({ day, minute: m });
                            setSelected(timed[focusIndex(clockStops, clockAt(clockStops, m))]?.stop.id ?? null);
                        }} />
                </div>
            )}

            <div className={`result-body result-body--${view}`}>
                <div className="result-line board-line">
                    {stops.length > 1 && (
                        <div className="board-line__tools">
                            <p className="subtle num">{t('board.day.summary', { n: stops.length, km: pathKm(stops).toFixed(1), min: travel })}<br />{t('plan2.reorder.hold')}</p>
                            <button className="btn btn-ghost btn-sm" aria-pressed={reordering} onClick={() => setReordering((v) => !v)}>
                                {reordering ? <ListOrdered size={15} aria-hidden="true" /> : <ArrowUpDown size={15} aria-hidden="true" />}
                                {t(reordering ? 'plan2.slot.doneEditing' : 'plan2.slot.edit')}
                            </button>
                        </div>
                    )}
                    {reordering ? (
                        <DraggablePlaceList
                            places={stops.map((s) => ({ place_id: s.id, name: s.name, address: s.address }))}
                            onReorder={(next) => run(reorderStops(trip.id, next.flatMap((p) => stops.find((s) => s.id === p.place_id) ?? [])))}
                            onRemove={(sid) => { const s = stops.find((x) => x.id === sid); if (s) void remove(s); }}
                        />
                    ) : stops.length > 0 ? (
                        <RouteLine segments={segments} now={tracking ? linePosition(clockStops, state) : null} selectLabel={t('common.edit')} onMove={move} />
                    ) : (
                        <p className="muted">{t('board.day.empty')}</p>
                    )}

                    <form className="board-add" onSubmit={(e) => { e.preventDefault(); if (query.trim()) { add(query.trim()); setQuery(''); } }}>
                        <label className="field__label" htmlFor="board-add">{t('board.add')}</label>
                        <div className="board-add__row">
                            {online && maps !== 'failed' ? (
                                <AddressAutocomplete inputId="board-add" value={query} onChange={setQuery} placeholder={t('board.add.placeholder')}
                                    onPick={(pid, name) => { void addPlace(pid, name); }} />
                            ) : (
                                <input id="board-add" className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('board.add.byName')} />
                            )}
                            <button className="btn btn-secondary" disabled={!query.trim() || adding}>
                                {adding ? <span className="spinner" aria-hidden="true" /> : <MapPinPlus size={16} aria-hidden="true" />} {t('board.add.submit')}
                            </button>
                        </div>
                        <p className="field__hint">{t('board.add.hint')}</p>
                    </form>
                </div>

                <aside className="result-side">
                    <div className="result-map">
                        <ItineraryMap
                            key={day}
                            places={mapPlaces}
                            center={trip.location ?? undefined}
                            selectedIndex={placed.findIndex((s) => s.id === selected)}
                            onSelectPlace={(i) => { setSelected(placed[i].id); setOpenStop(placed[i].id); }}
                            onPin={(at, pid) => { void pin(at, pid); }}
                        />
                    </div>
                    <p className="field__hint">{t(maps === 'failed' ? 'board.map.offline' : 'board.map.hint')}</p>
                </aside>
            </div>

            {editing && <StopSheet key={editing.id} trip={trip} stop={editing} date={date} run={run} onRemove={() => remove(editing)} onClose={() => setOpenStop(null)} />}
            {legIndex > 0 && (
                <LegSheet trip={trip} from={stops[legIndex - 1]} to={stops[legIndex]} options={legOptions(stops[legIndex - 1], stops[legIndex])}
                    run={run} onClose={() => setOpenLeg(null)} />
            )}
            <CheckInSheet key={stampFor?.id ?? 'none'} place={stampFor && asPlace(stampFor)} onClose={() => setStampFor(null)}
                onSubmit={async (place, data, progress) => {
                    const ok = await submitCheckIn(uid, place, data, progress, t, toast);
                    if (ok && stampFor) setStamped((prev) => new Set(prev).add(stampFor.id));
                    return ok;
                }} />
        </>
    );
};
