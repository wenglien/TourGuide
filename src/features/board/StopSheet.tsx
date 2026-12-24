import React, { useState } from 'react';
import { ExternalLink, Navigation, Trash2 } from 'lucide-react';
import { useLanguage } from '../../services/i18n';
import { Sheet } from '../../ui/Sheet';
import { fromMinutes, toMinutes } from '../../lib/clock';
import { safeUrl } from './attachments';
import { updateDocIn } from './boardService';
import { dayDate, weekday } from './logic/dates';
import { TRAVEL_MODES, type OpenPeriod, type TravelMode, type Trip, type TripStop } from './model';
import type { useTravel } from './travel';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

export const StopSheet: React.FC<{
    trip: Trip; stop: TripStop; date: string; run: (w: Promise<unknown>) => void; onRemove: () => void; onClose: () => void;
}> = ({ trip, stop, date, run, onRemove, onClose }) => {
    const { t } = useLanguage();
    const [form, setForm] = useState({
        name: stop.name, day: stop.day, start: stop.start ?? '', stay: String(stop.stay), note: stop.note, website: stop.website,
        checked: stop.checkedFor === date,
    });
    const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
    // null: hours untouched
    const [manual, setManual] = useState<{ days: number[]; open: string; close: string } | null>(null);

    const editHours = () => {
        const first = stop.hours?.[0];
        setManual({
            days: stop.hours ? [...new Set(stop.hours.map((p) => p.d))] : [0, 1, 2, 3, 4, 5, 6],
            open: first ? fromMinutes(first.o) : '09:00',
            close: first ? fromMinutes(first.c) : '17:00',
        });
    };

    const save = () => {
        const visit = dayDate(trip.startDate, form.day);
        const next: Partial<TripStop> = {
            name: form.name.trim() || stop.name,
            day: form.day,
            start: form.start || null,
            stay: Math.min(1440, Math.max(5, Math.round(Number(form.stay)) || stop.stay)),
            note: form.note.trim(),
            website: form.website.trim(),
            checkedFor: form.checked && form.day === stop.day ? visit : null,
        };
        if (form.day !== stop.day) next.order = Date.now(); // goes to the end of the other day
        if (manual) {
            const o = toMinutes(manual.open);
            const c = toMinutes(manual.close);
            next.hours = manual.days.map((d) => ({ d, o, c: c <= o ? c + 1440 : c }));
            next.hoursSource = 'manual';
            next.hoursAt = new Date().toISOString().slice(0, 10);
        }
        // Only what changed, so a companion's edit to another field survives.
        const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== stop[k as keyof TripStop]));
        if (Object.keys(patch).length) run(updateDocIn(trip.id, 'stops', stop.id, patch));
        onClose();
    };

    const site = safeUrl(form.website.trim())
        || `https://www.google.com/search?q=${encodeURIComponent(`${stop.name} ${t('board.hours.searchWords')}`)}`;

    return (
        <Sheet open onClose={onClose} title={stop.name} closeLabel={t('common.close')} footer={(
            <div className="sheet__actions">
                <button className="btn btn-ghost btn-danger" onClick={onRemove}><Trash2 size={16} aria-hidden="true" /> {t('plan2.remove.confirm')}</button>
                <button className="btn btn-primary" onClick={save}>{t('board.save')}</button>
            </div>
        )}>
            <div className="board-form">
                <label className="field board-form__wide">
                    <span className="field__label">{t('board.stop.name')}</span>
                    <input className="input" value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
                </label>
                <label className="field">
                    <span className="field__label">{t('board.stop.stay')}</span>
                    <input className="input num" type="number" inputMode="numeric" min={5} max={1440} step={5} value={form.stay} onChange={(e) => set({ stay: e.target.value })} />
                </label>
                <label className="field">
                    <span className="field__label">{t('board.stop.start')}</span>
                    <input className="input num" type="time" value={form.start} onChange={(e) => set({ start: e.target.value })} />
                </label>
                <p className="field__hint board-form__wide">{t('board.stop.start.hint')}</p>
                {trip.days > 1 && (
                    <label className="field board-form__wide">
                        <span className="field__label">{t('board.stop.day')}</span>
                        <select className="input" value={form.day} onChange={(e) => set({ day: Number(e.target.value) })}>
                            {Array.from({ length: trip.days }, (_, i) => i + 1).map((d) => (
                                <option key={d} value={d}>{t('generator.day', { n: d })} ({dayDate(trip.startDate, d).slice(5)} {t(`board.weekday.${weekday(dayDate(trip.startDate, d))}`)})</option>
                            ))}
                        </select>
                    </label>
                )}

                <section className="board-form__wide board-hours">
                    <h3>{t('plan2.place.hours')}</h3>
                    {manual ? (
                        <>
                            <div className="chips" role="group" aria-label={t('board.hours.openDays')}>
                                {WEEKDAYS.map((d) => (
                                    <button key={d} type="button" className="chip" aria-pressed={manual.days.includes(d)}
                                        onClick={() => setManual({ ...manual, days: manual.days.includes(d) ? manual.days.filter((x) => x !== d) : [...manual.days, d] })}>
                                        {t(`board.weekday.${d}`)}
                                    </button>
                                ))}
                            </div>
                            <div className="board-form">
                                <label className="field"><span className="field__label">{t('board.hours.open')}</span>
                                    <input className="input num" type="time" value={manual.open} onChange={(e) => e.target.value && setManual({ ...manual, open: e.target.value })} /></label>
                                <label className="field"><span className="field__label">{t('board.hours.close')}</span>
                                    <input className="input num" type="time" value={manual.close} onChange={(e) => e.target.value && setManual({ ...manual, close: e.target.value })} /></label>
                            </div>
                        </>
                    ) : (
                        <>
                            {stop.hours ? <HoursTable hours={stop.hours} today={weekday(date)} /> : <p className="muted">{t('board.hours.none')}</p>}
                            {stop.hoursAt && <p className="subtle">{t(`board.hours.source.${stop.hoursSource ?? 'manual'}`, { date: stop.hoursAt })}</p>}
                            <button type="button" className="btn btn-secondary btn-sm board-start" onClick={editHours}>{t('board.hours.edit')}</button>
                        </>
                    )}
                    <div className="notice">
                        <p>{t('board.hours.warn')}</p>
                        <a className="btn btn-ghost btn-sm" href={site} target="_blank" rel="noopener noreferrer">
                            <ExternalLink size={14} aria-hidden="true" /> {t(safeUrl(form.website.trim()) ? 'board.hours.site' : 'board.hours.search')}
                        </a>
                        <label className="board-check">
                            <input type="checkbox" checked={form.checked && form.day === stop.day} disabled={form.day !== stop.day} onChange={(e) => set({ checked: e.target.checked })} />
                            {t('board.hours.confirm', { date })}
                        </label>
                    </div>
                </section>

                <label className="field board-form__wide">
                    <span className="field__label">{t('board.stop.website')}</span>
                    <input className="input" type="url" value={form.website} placeholder="https://" onChange={(e) => set({ website: e.target.value })} />
                </label>
                <label className="field board-form__wide">
                    <span className="field__label">{t('board.note')}</span>
                    <textarea className="input" value={form.note} maxLength={2000} onChange={(e) => set({ note: e.target.value })} />
                </label>
            </div>
        </Sheet>
    );
};

const HoursTable: React.FC<{ hours: OpenPeriod[]; today: number }> = ({ hours, today }) => {
    const { t } = useLanguage();
    if (hours.length === 1 && hours[0].c >= 7 * 1440) return <p>{t('board.hours.always')}</p>;
    return (
        <ul className="hours board-hours__table">
            {WEEKDAYS.map((d) => {
                const list = hours.filter((p) => p.d === d).sort((a, b) => a.o - b.o);
                return (
                    <li key={d} className={d === today ? 'is-today' : ''}>
                        <span>{t(`board.weekday.${d}`)}</span>
                        <span className="num">{list.length ? list.map((p) => `${fromMinutes(p.o)}–${fromMinutes(p.c)}`).join(', ') : t('board.hours.dayOff')}</span>
                    </li>
                );
            })}
        </ul>
    );
};

export const LegSheet: React.FC<{
    trip: Trip; from: TripStop; to: TripStop; options: ReturnType<ReturnType<typeof useTravel>['options']>;
    run: (w: Promise<unknown>) => void; onClose: () => void;
}> = ({ trip, from, to, options, run, onClose }) => {
    const { t } = useLanguage();
    const pick = (legMode: TravelMode | null) => {
        if (legMode !== to.legMode) run(updateDocIn(trip.id, 'stops', to.id, { legMode }));
        onClose();
    };
    const spot = (s: TripStop) => (s.location ? `${s.location.lat},${s.location.lng}` : s.name);
    const google = { walk: 'walking', transit: 'transit', drive: 'driving' }[to.legMode ?? (trip.mode === 'auto' ? 'transit' : trip.mode)];
    const url = `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', origin: spot(from), destination: spot(to), travelmode: google })}`;
    return (
        <Sheet open onClose={onClose} title={t('board.leg.title', { name: to.name })} closeLabel={t('common.close')} footer={(
            <div className="sheet__actions">
                <a className="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer"><Navigation size={16} aria-hidden="true" /> {t('plan2.day.openMaps')}</a>
            </div>
        )}>
            <ul className="menu">
                {options && TRAVEL_MODES.map((mode) => (
                    <li key={mode}>
                        <button className="menu__item board-mode" aria-pressed={to.legMode === mode} onClick={() => pick(mode)}>
                            <span><strong>{t(`board.mode.${mode}`)}</strong></span>
                            <span className="num">{t(options[mode]!.estimated ? 'board.leg.aboutMin' : 'board.leg.min', { n: options[mode]!.minutes })}</span>
                        </button>
                    </li>
                ))}
                <li>
                    <button className="menu__item board-mode" aria-pressed={to.legMode === null} onClick={() => pick(null)}>
                        <span><strong>{t('board.leg.follow')}</strong><small>{t(`board.mode.${trip.mode}.desc`)}</small></span>
                    </button>
                </li>
            </ul>
            <p className="field__hint">{t('board.leg.hint')}</p>
        </Sheet>
    );
};
