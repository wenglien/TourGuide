import React, { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BellRing, CloudOff, RefreshCw, Settings2, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../services/i18n';
import { useGoogleMaps } from '../../services/googleReady';
import { useFeedback } from '../../ui/feedbackContext';
import { useLogin } from '../../app/useLogin';
import { localToday } from '../../lib/itinerary';
import { BookingsTab } from './BookingsTab';
import { MoneyTab } from './MoneyTab';
import { PeopleSheet, SettingsSheet } from './TripSheets';
import { PlanTab } from './PlanTab';
import { PrepTab } from './PrepTab';
import { dayDate, daysBetween } from './logic/dates';
import { buildDay } from './logic/schedule';
import type { TripStop } from './model';
import { useTravel } from './travel';
import { peopleOf, useBoard, useLasting, useOnline } from './useBoard';
import { useReminders, type NextUp } from './useReminders';
import '../plan/plan.css';
import '../trips/trips.css';
import './board.css';

type Tab = 'plan' | 'bookings' | 'money' | 'prep';
const TABS: Tab[] = ['plan', 'bookings', 'money', 'prep'];

export const BoardPage: React.FC = () => {
    const { id = '' } = useParams<{ id: string }>();
    const { user, loading } = useAuth();
    const { t } = useLanguage();
    const login = useLogin();

    if (loading) return <div className="loading-screen"><span className="spinner" aria-label={t('common.loading')} /></div>;
    if (!user) {
        return (
            <div className="page"><div className="empty">
                <h1 className="page-title">{t('board.signedOut.title')}</h1>
                <p>{t('board.signedOut.desc')}</p>
                <button className="btn btn-primary" onClick={login}>{t('trips.signedOut.cta')}</button>
            </div></div>
        );
    }
    // keyed so switching trips never shows one trip's data under another
    return <BoardView key={`${id}-${user.uid}`} id={id} uid={user.uid} />;
};

const BoardView: React.FC<{ id: string; uid: string }> = ({ id, uid }) => {
    const { t } = useLanguage();
    const { toast } = useFeedback();
    const board = useBoard(id, uid);
    const { trip, byDay, bookings } = board;
    const online = useOnline();
    const maps = useGoogleMaps();
    const syncing = useLasting(board.pending);
    const [tab, setTab] = useState<Tab>('plan');
    const [pickedDay, setDay] = useState<number | null>(null);
    const [sheet, setSheet] = useState<'people' | 'settings' | null>(null);

    /** Writes land on screen at once; this only reports the ones the server turns down. */
    const run = useCallback((write: Promise<unknown>) => {
        write.catch((e) => toast(t(e?.code === 'permission-denied' ? 'board.error.denied' : 'board.error.save'), 'error'));
    }, [toast, t]);

    const todayDay = trip ? daysBetween(trip.startDate, localToday()) + 1 : 0;
    const onTrip = Boolean(trip && todayDay >= 1 && todayDay <= trip.days);
    const day = Math.min(pickedDay ?? (onTrip ? todayDay : 1), trip?.days ?? 1);

    // Ask Google about the day on screen and, for reminders, today. Other days use what's stored or an estimate.
    const pairs = useMemo(() => [...new Set(onTrip ? [day, todayDay] : [day])].flatMap((d) => {
        const list = byDay.get(d) ?? [];
        return list.slice(1).map((s, i) => [list[i], s] as [TripStop, TripStop]);
    }), [byDay, day, todayDay, onTrip]);
    const { options, leg } = useTravel(trip, pairs, trip ? dayDate(trip.startDate, day) : localToday(), maps);

    const days = useMemo(() => (trip
        ? Array.from({ length: trip.days }, (_, i) => buildDay(byDay.get(i + 1) ?? [], trip.dayStart, leg))
        : []), [trip, byDay, leg]);

    const reminder = (n: NextUp): [string, string] => [
        t('board.next.title', { time: n.time, name: n.name }),
        n.isBooking ? t('board.next.booking') : n.travel !== null ? t('board.next.leave', { n: n.travel }) : t('board.next.first'),
    ];
    const next = useReminders(trip, onTrip ? days[todayDay - 1] ?? [] : [], bookings, reminder);

    if (board.denied) {
        return (
            <div className="page"><div className="empty">
                <h1 className="page-title">{t('board.denied.title')}</h1>
                <p>{t(online ? 'board.denied.desc' : 'board.denied.offline')}</p>
                <Link to="/me" className="btn btn-primary">{t('board.back')}</Link>
            </div></div>
        );
    }
    if (!trip) return <div className="loading-screen"><span className="spinner" aria-label={t('common.loading')} /></div>;

    const people = peopleOf(trip);

    return (
        <div className="page board">
            <header className="board-head">
                <div className="board-head__main">
                    <h1 className="result-head__city">{trip.title}</h1>
                    <p className="result-head__date num">{trip.startDate}{trip.days > 1 && ` – ${dayDate(trip.startDate, trip.days)}`}</p>
                </div>
                <div className="board-head__actions">
                    <button className="btn btn-secondary" onClick={() => setSheet('people')}>
                        <UserPlus size={16} aria-hidden="true" /> {t('board.people')} <span className="num">{people.active.length}</span>
                    </button>
                    <button className="btn btn-secondary" onClick={() => setSheet('settings')} aria-label={t('board.settings')}>
                        <Settings2 size={18} aria-hidden="true" />
                    </button>
                </div>
            </header>

            {(!online || syncing) && (
                <p className="notice board-status" role="status">
                    {online ? <RefreshCw size={16} aria-hidden="true" /> : <CloudOff size={16} aria-hidden="true" />}
                    {t(online ? 'board.syncing' : board.pending ? 'board.offline.pending' : 'board.offline')}
                </p>
            )}
            {next && (
                <p className="notice board-status" role="status">
                    <BellRing size={16} aria-hidden="true" />
                    <span><strong>{reminder(next)[0]}</strong> {reminder(next)[1]}</span>
                </p>
            )}

            <div className="trips-tabs board-tabs" role="tablist" aria-label={trip.title}>
                {TABS.map((id) => (
                    <button key={id} role="tab" id={`board-tab-${id}`} aria-controls="board-panel" aria-selected={tab === id} className="trips-tab" onClick={() => setTab(id)}>
                        {t(`board.tab.${id}`)}
                        {id === 'bookings' && bookings.length > 0 && <span className="trips-tab__count num">{bookings.length}</span>}
                    </button>
                ))}
            </div>

            <section role="tabpanel" id="board-panel" aria-labelledby={`board-tab-${tab}`} className="board-panel">
                {tab === 'plan' && (
                    <PlanTab trip={trip} day={day} onDay={setDay} stops={byDay.get(day) ?? []} timed={days[day - 1] ?? []}
                        legOptions={options} maps={maps} online={online} uid={uid} run={run} />
                )}
                {tab === 'bookings' && <BookingsTab trip={trip} bookings={bookings} files={board.files} run={run} />}
                {tab === 'money' && <MoneyTab trip={trip} expenses={board.expenses} uid={uid} run={run} />}
                {tab === 'prep' && <PrepTab trip={trip} days={days} board={board} online={online} onOpenDay={(d) => { setDay(d); setTab('plan'); }} />}
            </section>

            {sheet === 'people' && <PeopleSheet trip={trip} uid={uid} online={online} run={run} onClose={() => setSheet(null)} />}
            {sheet === 'settings' && <SettingsSheet trip={trip} uid={uid} board={board} online={online} run={run} onClose={() => setSheet(null)} />}
        </div>
    );
};

export default BoardPage;
