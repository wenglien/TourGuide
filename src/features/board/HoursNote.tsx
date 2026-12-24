import React from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useLanguage } from '../../services/i18n';
import { checkHours, type TimedStop } from './logic/schedule';

/** Whether the visit fits the opening hours we know of. Never says "open": the data can be out of date. */
export const HoursNote: React.FC<{ timed: TimedStop; date: string }> = ({ timed, date }) => {
    const { t } = useLanguage();
    const { stop } = timed;
    const check = checkHours(stop.hours, date, timed.arrive, timed.depart);
    const bad = check.kind !== 'ok' && check.kind !== 'unknown';
    return (
        <>
            {bad && (
                <span className="is-bad">
                    <TriangleAlert size={13} aria-hidden="true" /> {t(`board.hours.${check.kind}`, 'at' in check ? { at: check.at } : undefined)}
                </span>
            )}
            {stop.checkedFor === date
                ? <span className="is-good"><CircleCheck size={13} aria-hidden="true" /> {t('board.hours.checked')}</span>
                : !bad && <span>{t(`board.hours.${check.kind}`)}</span>}
        </>
    );
};
