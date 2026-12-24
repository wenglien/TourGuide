import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FirebaseError } from 'firebase/app';
import { useAuth } from '../../context/AuthContext';
import { useLogin } from '../../app/useLogin';
import { useLanguage } from '../../services/i18n';
import { joinTrip } from './boardService';

export const JoinPage: React.FC = () => {
    const { id = '', code = '' } = useParams<{ id: string; code: string }>();
    const { user, loading } = useAuth();
    const { t } = useLanguage();
    const login = useLogin();
    const navigate = useNavigate();
    const [state, setState] = useState<'idle' | 'busy' | 'bad' | 'offline'>('idle');

    const join = async () => {
        if (!user) return;
        if (!navigator.onLine) { setState('offline'); return; }
        setState('busy');
        try {
            await joinTrip(user, id, code);
            navigate(`/t/${id}`, { replace: true });
        } catch (e) {
            const reason = e instanceof FirebaseError ? e.code : '';
            setState(['permission-denied', 'not-found'].includes(reason) ? 'bad' : 'offline');
        }
    };

    if (loading) return <div className="loading-screen"><span className="spinner" aria-label={t('common.loading')} /></div>;
    return (
        <div className="page"><div className="empty">
            <h1 className="page-title">{t('board.join.title')}</h1>
            <p>{t(user ? 'board.join.desc' : 'board.join.signIn')}</p>
            {(state === 'bad' || state === 'offline') && <p className="notice notice--error" role="alert">{t(`board.join.${state}`)}</p>}
            {user
                ? <button className="btn btn-primary" onClick={join} disabled={state === 'busy'}>{state === 'busy' && <span className="spinner" aria-hidden="true" />}{t('board.join.go')}</button>
                : <button className="btn btn-primary" onClick={login}>{t('trips.signedOut.cta')}</button>}
        </div></div>
    );
};

export default JoinPage;
