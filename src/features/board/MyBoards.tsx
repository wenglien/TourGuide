import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import type { User } from 'firebase/auth';
import { useLanguage } from '../../services/i18n';
import { NewTripSheet } from './TripSheets';
import type { Trip } from './model';
import './board.css';

export const MyBoards: React.FC<{ user: User; trips: Trip[]; query: string }> = ({ user, trips, query }) => {
    const { t } = useLanguage();
    const [creating, setCreating] = useState(false);
    const q = query.trim().toLowerCase();
    return (
        <>
            <button className="btn btn-secondary board-start" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> {t('board.new')}</button>
            <ul className="trip-list">
                {trips.filter((x) => `${x.title} ${x.startDate}`.toLowerCase().includes(q)).map((trip) => (
                    <li key={trip.id} className="trip-item">
                        <Link className="trip-item__main board-link" to={`/t/${trip.id}`}>
                            <span className="trip-item__city">{trip.title}</span>
                            <span className="trip-item__meta">
                                <span className="num">{trip.startDate}</span>
                                <span>{t('plan2.days.n', { n: trip.days })}</span>
                                {trip.memberIds.length > 1 && <span className="trip-item__public">{t('board.people.n', { n: trip.memberIds.length })}</span>}
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
            {creating && <NewTripSheet user={user} onClose={() => setCreating(false)} />}
        </>
    );
};
