import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link2, LogOut, RefreshCw, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { useLanguage } from '../../services/i18n';
import { useFeedback } from '../../ui/feedbackContext';
import { Sheet } from '../../ui/Sheet';
import { localToday } from '../../lib/itinerary';
import { createTrip, deleteTrip, leaveTrip, removeMember, resetInvite, setTripShape, updateTrip, written } from './boardService';
import { CURRENCIES } from './logic/money';
import { isIsoDate } from './logic/dates';
import type { Trip } from './model';
import { peopleOf, type Board } from './useBoard';

type Run = (w: Promise<unknown>) => void;
const MAX_DAYS = 60;
const clampDays = (s: string) => Math.min(MAX_DAYS, Math.max(1, Math.round(Number(s)) || 1));

export const PeopleSheet: React.FC<{ trip: Trip; uid: string; online: boolean; run: Run; onClose: () => void }> = ({ trip, uid, online, run, onClose }) => {
    const { t } = useLanguage();
    const { toast, confirm } = useFeedback();
    const [guest, setGuest] = useState('');
    const owner = trip.ownerId === uid;
    const { name } = peopleOf(trip);
    const link = `${window.location.origin}/join/${trip.id}/${trip.inviteCode}`;

    const invite = async () => {
        if (navigator.share) {
            try { await navigator.share({ title: trip.title, text: t('board.invite.text', { title: trip.title }), url: link }); return; } catch (e) {
                if (e instanceof DOMException && e.name === 'AbortError') return;
            }
        }
        try { await navigator.clipboard.writeText(link); toast(t('board.invite.copied')); } catch { toast(link); }
    };
    const kick = async (id: string) => {
        const ok = await confirm({ title: t('board.people.remove', { name: name(id) }), message: t('board.people.remove.desc'), confirmLabel: t('plan2.remove.confirm'), cancelLabel: t('common.cancel'), danger: true });
        if (ok) run(removeMember(trip.id, id));
    };
    const reset = async () => {
        const ok = await confirm({ title: t('board.invite.reset.title'), message: t('board.invite.reset.desc'), confirmLabel: t('board.invite.reset'), cancelLabel: t('common.cancel') });
        if (ok) { run(resetInvite(trip.id)); toast(t('board.invite.reset.done')); }
    };
    const addGuest = (e: React.FormEvent) => {
        e.preventDefault();
        if (!guest.trim()) return;
        run(updateTrip(trip.id, { [`guests.g${crypto.randomUUID().replace(/-/g, '')}`]: { name: guest.trim().slice(0, 40) } }));
        setGuest('');
    };

    return (
        <Sheet open onClose={onClose} title={t('board.people')} closeLabel={t('common.close')}>
            <div className="board-stack">
                <button className="btn btn-primary board-start" onClick={invite} disabled={!online}><Link2 size={16} aria-hidden="true" /> {t('board.invite')}</button>
                <p className="field__hint">{t('board.invite.hint')}</p>
                <ul className="board-rows">
                    {trip.memberIds.map((id) => (
                        <li key={id}>
                            <span className="board-rows__main"><strong>{name(id)}{id === uid && ` (${t('board.people.you')})`}</strong><small>{t(id === trip.ownerId ? 'board.people.owner' : 'board.people.member')}</small></span>
                            {owner && id !== uid && <button className="icon-btn" onClick={() => kick(id)} aria-label={t('plan2.reorder.remove', { name: name(id) })}><X size={16} aria-hidden="true" /></button>}
                        </li>
                    ))}
                    {Object.entries(trip.guests).map(([id, g]) => (
                        <li key={id}><span className="board-rows__main"><strong>{g.name}</strong><small>{t('board.people.guest')}</small></span></li>
                    ))}
                </ul>
                <form className="board-add__row" onSubmit={addGuest}>
                    <input className="input" value={guest} maxLength={40} onChange={(e) => setGuest(e.target.value)} placeholder={t('board.people.addGuest')} aria-label={t('board.people.addGuest')} />
                    <button className="btn btn-secondary" disabled={!guest.trim()}>{t('board.add.submit')}</button>
                </form>
                {owner && <button className="btn btn-ghost btn-sm board-start" onClick={reset}><RefreshCw size={14} aria-hidden="true" /> {t('board.invite.reset')}</button>}
            </div>
        </Sheet>
    );
};

export const SettingsSheet: React.FC<{ trip: Trip; uid: string; board: Board; online: boolean; run: Run; onClose: () => void }> = ({ trip, uid, board, online, run, onClose }) => {
    const { t } = useLanguage();
    const { toast, confirm } = useFeedback();
    const navigate = useNavigate();
    const owner = trip.ownerId === uid;
    const [f, setF] = useState({ title: trip.title, startDate: trip.startDate, days: String(trip.days), dayStart: trip.dayStart, mode: trip.mode, currency: trip.currency });
    const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

    const save = () => {
        const next: Partial<Trip> = {
            title: f.title.trim() || trip.title, startDate: isIsoDate(f.startDate) ? f.startDate : trip.startDate, days: clampDays(f.days),
            dayStart: f.dayStart || trip.dayStart, mode: f.mode, currency: f.currency,
        };
        run(setTripShape(trip, next, board.stops));
        onClose();
    };
    const end = async () => {
        const ok = await confirm({
            title: t(owner ? 'board.delete.title' : 'board.leave.title', { title: trip.title }), message: t(owner ? 'board.delete.desc' : 'board.leave.desc'),
            confirmLabel: t(owner ? 'board.delete' : 'board.leave'), cancelLabel: t('common.cancel'), danger: true,
        });
        if (!ok) return;
        try {
            await (owner ? deleteTrip(trip.id) : written(leaveTrip(trip.id, uid)));
            navigate('/me');
        } catch { toast(t('board.error.save'), 'error'); }
    };

    return (
        <Sheet open onClose={onClose} title={t('board.settings')} closeLabel={t('common.close')} footer={(
            <div className="sheet__actions">
                <button className="btn btn-ghost btn-danger" onClick={end} disabled={!online}>
                    {owner ? <Trash2 size={16} aria-hidden="true" /> : <LogOut size={16} aria-hidden="true" />} {t(owner ? 'board.delete' : 'board.leave')}
                </button>
                <button className="btn btn-primary" onClick={save}>{t('board.save')}</button>
            </div>
        )}>
            <div className="board-form">
                <label className="field board-form__wide"><span className="field__label">{t('board.trip.title')}</span>
                    <input className="input" value={f.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} /></label>
                <label className="field"><span className="field__label">{t('generator.date')}</span>
                    <input className="input num" type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} /></label>
                <label className="field"><span className="field__label">{t('generator.duration')}</span>
                    <input className="input num" type="number" inputMode="numeric" min={1} max={MAX_DAYS} value={f.days} onChange={(e) => set({ days: e.target.value })} /></label>
                <label className="field"><span className="field__label">{t('board.trip.dayStart')}</span>
                    <input className="input num" type="time" value={f.dayStart} onChange={(e) => set({ dayStart: e.target.value })} /></label>
                <label className="field"><span className="field__label">{t('board.trip.mode')}</span>
                    <select className="input" value={f.mode} onChange={(e) => set({ mode: e.target.value as Trip['mode'] })}>
                        {(['auto', 'walk', 'transit', 'drive'] as const).map((m) => <option key={m} value={m}>{t(`board.mode.${m}`)}</option>)}
                    </select></label>
                <label className="field board-form__wide"><span className="field__label">{t('board.trip.currency')}</span>
                    <select className="input" value={f.currency} disabled={board.expenses.length > 0} onChange={(e) => set({ currency: e.target.value })}>
                        {[...new Set([trip.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}
                    </select>
                    {board.expenses.length > 0 && <span className="field__hint">{t('board.trip.currency.locked')}</span>}</label>
            </div>
        </Sheet>
    );
};

export const NewTripSheet: React.FC<{ user: User; onClose: () => void }> = ({ user, onClose }) => {
    const { t } = useLanguage();
    const { toast } = useFeedback();
    const navigate = useNavigate();
    const [f, setF] = useState({ title: '', startDate: localToday(), days: '3' });
    const [busy, setBusy] = useState(false);
    const create = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!f.title.trim() || !isIsoDate(f.startDate)) return;
        setBusy(true);
        try { navigate(`/t/${await createTrip(user, { title: f.title.trim(), startDate: f.startDate, days: clampDays(f.days) })}`); } catch {
            toast(t('board.error.save'), 'error');
            setBusy(false);
        }
    };
    return (
        <Sheet open onClose={onClose} title={t('board.new')} closeLabel={t('common.close')}>
            <form className="board-form" onSubmit={create}>
                <label className="field board-form__wide"><span className="field__label">{t('board.trip.title')}</span>
                    <input className="input" value={f.title} maxLength={80} placeholder={t('board.new.placeholder')} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
                <label className="field"><span className="field__label">{t('generator.date')}</span>
                    <input className="input num" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></label>
                <label className="field"><span className="field__label">{t('generator.duration')}</span>
                    <input className="input num" type="number" inputMode="numeric" min={1} max={MAX_DAYS} value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></label>
                <button className="btn btn-primary board-form__wide" disabled={busy || !f.title.trim()}>{t('board.new.create')}</button>
            </form>
        </Sheet>
    );
};
