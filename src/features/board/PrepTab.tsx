import React, { useEffect, useState } from 'react';
import { BellRing, CalendarPlus, CircleCheck, CircleDashed, FileText, TriangleAlert } from 'lucide-react';
import { useLanguage } from '../../services/i18n';
import { useFeedback } from '../../ui/feedbackContext';
import { downloadIcs, downloadPdf } from './exportBoard';
import { dayDate } from './logic/dates';
import { checkHours, type TimedStop } from './logic/schedule';
import type { Trip } from './model';
import type { Board } from './useBoard';

const Row: React.FC<{ ok: boolean; children: React.ReactNode }> = ({ ok, children }) => (
    <li className={ok ? 'is-good' : ''}>{ok ? <CircleCheck size={18} aria-hidden="true" /> : <CircleDashed size={18} aria-hidden="true" />}<span>{children}</span></li>
);

export const PrepTab: React.FC<{ trip: Trip; days: TimedStop[][]; board: Board; online: boolean; onOpenDay: (d: number) => void }> = ({ trip, days, board, online, onOpenDay }) => {
    const { t, language } = useLanguage();
    const { toast } = useFeedback();
    const [busy, setBusy] = useState(false);
    const canNotify = 'Notification' in window;
    const [permission, setPermission] = useState(canNotify ? Notification.permission : 'denied');
    const [appCached, setAppCached] = useState(false);

    // Browsers may clear a site that isn't used for a while; ask to be kept.
    useEffect(() => {
        void navigator.storage?.persist?.();
        void navigator.serviceWorker?.getRegistration().then((r) => setAppCached(Boolean(r?.active)));
    }, []);

    const toCheck = days.flatMap((day, i) => {
        const date = dayDate(trip.startDate, i + 1);
        return day.filter((x) => x.stop.checkedFor !== date).map((x) => {
            const check = checkHours(x.stop.hours, date, x.arrive, x.depart);
            return { x, day: i + 1, check, bad: check.kind !== 'ok' && check.kind !== 'unknown' };
        });
    }).sort((a, b) => Number(b.bad) - Number(a.bad));

    const pdf = async () => {
        setBusy(true);
        try { await downloadPdf(trip, days, board.bookings, board.files, t); } catch (e) { console.error(e); toast(t('board.pdf.failed'), 'error'); } finally { setBusy(false); }
    };

    return (
        <div className="board-stack">
            <section className="board-stack">
                <h2 className="section-heading">{t('board.prep.offline')}</h2>
                <ul className="board-ready">
                    <Row ok={appCached}>{t(appCached ? 'board.prep.app' : 'board.prep.app.no')}</Row>
                    <Row ok={Boolean(board.syncedAt)}>
                        {board.syncedAt
                            ? t('board.prep.data', { n: board.stops.length, b: board.bookings.length, f: board.files.length, time: new Date(board.syncedAt).toLocaleString(language, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })
                            : t(online ? 'board.prep.data.busy' : 'board.prep.data.no')}
                    </Row>
                </ul>
                <div className="notice">
                    <p><strong>{t('board.prep.map')}</strong> {t('board.prep.map.desc')}</p>
                </div>
                <div className="board-actions">
                    <button className="btn btn-primary" onClick={pdf} disabled={busy}>
                        {busy ? <span className="spinner" aria-hidden="true" /> : <FileText size={16} aria-hidden="true" />} {t('board.prep.pdf')}
                    </button>
                    <button className="btn btn-secondary" onClick={() => downloadIcs(trip, days, board.bookings, t)}>
                        <CalendarPlus size={16} aria-hidden="true" /> {t('board.prep.ics')}
                    </button>
                </div>
                <p className="field__hint">{t('board.prep.export.hint')}</p>
            </section>

            <section className="board-stack">
                <h2 className="section-heading">{t('board.prep.remind')}</h2>
                <p className="muted">{t('board.prep.remind.desc')}</p>
                {permission === 'granted' ? <p className="board-ready is-good"><CircleCheck size={18} aria-hidden="true" /> {t('board.prep.remind.on')}</p>
                    : permission === 'denied' ? <p className="subtle">{t('board.prep.remind.blocked')}</p>
                        : (
                            <button className="btn btn-secondary board-start" onClick={async () => setPermission(await Notification.requestPermission())}>
                                <BellRing size={16} aria-hidden="true" /> {t('board.prep.remind.allow')}
                            </button>
                        )}
            </section>

            <section className="board-stack">
                <h2 className="section-heading">{t('board.prep.check')}</h2>
                <p className="muted">{t('board.hours.warn')}</p>
                {toCheck.length === 0 ? <p className="muted">{t(board.stops.length ? 'board.prep.check.done' : 'board.day.empty')}</p> : (
                    <ul className="board-rows">
                        {toCheck.map(({ x, day, check, bad }) => (
                            <li key={x.stop.id}>
                                <span className="board-rows__main">
                                    <strong>{x.stop.name}</strong>
                                    <small className={bad ? 'is-bad' : ''}>
                                        {bad && <TriangleAlert size={13} aria-hidden="true" />} {t('generator.day', { n: day })} {t(`board.hours.${check.kind}`, 'at' in check ? { at: check.at } : undefined)}
                                    </small>
                                </span>
                                <button className="btn btn-ghost btn-sm" onClick={() => onOpenDay(day)}>{t('board.prep.check.open')}</button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
};
