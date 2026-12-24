import React, { useState } from 'react';
import { ArrowRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLanguage } from '../../services/i18n';
import { useFeedback } from '../../ui/feedbackContext';
import { Sheet } from '../../ui/Sheet';
import { localToday } from '../../lib/itinerary';
import { addDocTo, deleteDocIn, updateDocIn, type NewExpense } from './boardService';
import { CURRENCIES, formatMoney, settle, type Transfer } from './logic/money';
import { EXPENSE_TYPES, type ExpenseType, type Trip, type TripExpense } from './model';
import { peopleOf } from './useBoard';

export const MoneyTab: React.FC<{ trip: Trip; expenses: TripExpense[]; uid: string; run: (w: Promise<unknown>) => void }> = ({ trip, expenses, uid, run }) => {
    const { t } = useLanguage();
    const { confirm } = useFeedback();
    const [editing, setEditing] = useState<TripExpense | 'new' | null>(null);
    const { active, name } = peopleOf(trip);
    const { total, paid, share, transfers } = settle(expenses, trip.currency);
    const money = (n: number) => formatMoney(n, trip.currency);
    const everyone = [...new Set([...active, ...Object.keys(paid), ...Object.keys(share)])];

    const payBack = async (x: Transfer) => {
        const ok = await confirm({
            title: t('board.money.paidBack.title', { from: name(x.from), to: name(x.to), amount: money(x.amount) }),
            confirmLabel: t('board.money.paidBack'), cancelLabel: t('common.cancel'),
        });
        if (!ok) return;
        const e: NewExpense = { kind: 'payback', type: 'other', title: '', amount: x.amount, currency: trip.currency, rate: 1, date: localToday(), paidBy: x.from, splitWith: [x.to] };
        run(addDocTo(trip.id, 'expenses', e).done);
    };
    const remove = async (e: TripExpense) => {
        const ok = await confirm({ title: t('board.money.delete', { name: e.title || t('board.money.payback') }), confirmLabel: t('board.delete'), cancelLabel: t('common.cancel'), danger: true });
        if (ok) run(deleteDocIn(trip.id, 'expenses', e.id));
    };

    return (
        <div className="board-stack">
            <div className="board-money__top">
                <p><span className="subtle">{t('board.money.total')}</span><strong className="board-money__total num">{money(total)}</strong></p>
                <button className="btn btn-primary" onClick={() => setEditing('new')}><Plus size={16} aria-hidden="true" /> {t('board.money.add')}</button>
            </div>

            {active.length === 1 && <p className="notice">{t('board.money.alone')}</p>}

            {total > 0 && (
                <section className="board-stack">
                    <h2 className="section-heading">{t('board.money.settle')}</h2>
                    {transfers.length === 0 ? <p className="muted">{t('board.money.even')}</p> : (
                        <ul className="board-rows">
                            {transfers.map((x) => (
                                <li key={`${x.from}-${x.to}`}>
                                    <span className="board-transfer"><strong>{name(x.from)}</strong> <ArrowRight size={16} aria-label={t('board.money.to')} /> <strong>{name(x.to)}</strong></span>
                                    <span className="num">{money(x.amount)}</span>
                                    <button className="btn btn-ghost btn-sm" onClick={() => payBack(x)}>{t('board.money.paidBack')}</button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <table className="board-table">
                        <thead><tr><th>{t('board.people')}</th><th>{t('board.money.paid')}</th><th>{t('board.money.share')}</th></tr></thead>
                        <tbody>{everyone.map((id) => (
                            <tr key={id}><td>{name(id)}</td><td className="num">{money(paid[id] ?? 0)}</td><td className="num">{money(share[id] ?? 0)}</td></tr>
                        ))}</tbody>
                    </table>
                </section>
            )}

            <section className="board-stack">
                <h2 className="section-heading">{t('board.money.list')}</h2>
                {expenses.length === 0 && <p className="muted">{t('board.money.empty')}</p>}
                <ul className="board-rows">
                    {[...expenses].sort((a, b) => b.date.localeCompare(a.date)).map((e) => (
                        <li key={e.id}>
                            <span className="board-rows__main">
                                <strong>{e.kind === 'payback' ? t('board.money.payback') : e.title}</strong>
                                <small>
                                    <span className="num">{e.date}</span>{' '}
                                    {e.kind === 'payback'
                                        ? `${name(e.paidBy)} → ${e.splitWith.map(name).join(', ')}`
                                        : t('board.money.by', { name: name(e.paidBy), n: e.splitWith.length })}
                                </small>
                            </span>
                            <span className="num">{formatMoney(e.amount, e.currency)}{e.currency !== trip.currency && <small className="subtle"> ≈ {money(e.amount * e.rate)}</small>}</span>
                            <span className="board-rows__tools">
                                {e.kind === 'spend' && <button className="icon-btn" onClick={() => setEditing(e)} aria-label={`${t('common.edit')} ${e.title}`}><Pencil size={16} aria-hidden="true" /></button>}
                                <button className="icon-btn" onClick={() => remove(e)} aria-label={t('board.money.delete', { name: e.title || t('board.money.payback') })}><Trash2 size={16} aria-hidden="true" /></button>
                            </span>
                        </li>
                    ))}
                </ul>
            </section>

            {editing && (
                <ExpenseSheet trip={trip} uid={uid} expense={editing === 'new' ? null : editing} expenses={expenses} onClose={() => setEditing(null)}
                    onSave={(data) => {
                        run(editing === 'new' ? addDocTo(trip.id, 'expenses', data).done : updateDocIn(trip.id, 'expenses', editing.id, data));
                        setEditing(null);
                    }} />
            )}
        </div>
    );
};

const ExpenseSheet: React.FC<{
    trip: Trip; uid: string; expense: TripExpense | null; expenses: TripExpense[]; onClose: () => void; onSave: (e: NewExpense) => void;
}> = ({ trip, uid, expense, expenses, onClose, onSave }) => {
    const { t } = useLanguage();
    const { active, name } = peopleOf(trip);
    // People who left still show on the expenses they were part of.
    const people = [...new Set([...active, ...(expense ? [expense.paidBy, ...expense.splitWith] : [])])];
    const lastRate = (currency: string) => String([...expenses].sort((a, b) => b.date.localeCompare(a.date)).find((e) => e.currency === currency)?.rate ?? '');
    const [f, setF] = useState({
        type: expense?.type ?? 'food' as ExpenseType, title: expense?.title ?? '', amount: expense ? String(expense.amount) : '',
        currency: expense?.currency ?? trip.currency, rate: expense ? String(expense.rate) : '1', date: expense?.date ?? localToday(),
        paidBy: expense?.paidBy ?? uid, splitWith: expense?.splitWith ?? active,
    });
    const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
    const amount = Number(f.amount);
    const rate = f.currency === trip.currency ? 1 : Number(f.rate);
    const ok = amount > 0 && rate > 0 && Number.isFinite(amount * rate) && f.splitWith.length > 0;
    return (
        <Sheet open onClose={onClose} title={t(expense ? 'board.money.edit' : 'board.money.add')} closeLabel={t('common.close')} footer={(
            <div className="sheet__actions">
                <button className="btn btn-primary" disabled={!ok} onClick={() => onSave({
                    kind: 'spend', type: f.type, title: f.title.trim() || t(`board.money.type.${f.type}`), amount, currency: f.currency, rate, date: f.date || localToday(), paidBy: f.paidBy, splitWith: f.splitWith,
                })}>{t('board.save')}</button>
            </div>
        )}>
            <div className="board-form">
                <label className="field"><span className="field__label">{t('board.money.amount')}</span>
                    <input className="input num" type="number" inputMode="decimal" min="0" step="any" value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></label>
                <label className="field"><span className="field__label">{t('board.money.currency')}</span>
                    <select className="input" value={f.currency} onChange={(e) => set({ currency: e.target.value, rate: lastRate(e.target.value) })}>
                        {[...new Set([trip.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}
                    </select></label>
                {f.currency !== trip.currency && (
                    <label className="field board-form__wide"><span className="field__label">{t('board.money.rate', { from: f.currency, to: trip.currency })}</span>
                        <input className="input num" type="number" inputMode="decimal" min="0" step="any" value={f.rate} onChange={(e) => set({ rate: e.target.value })} />
                        {ok && <span className="field__hint num">≈ {formatMoney(amount * rate, trip.currency)}</span>}</label>
                )}
                <label className="field"><span className="field__label">{t('board.money.type')}</span>
                    <select className="input" value={f.type} onChange={(e) => set({ type: e.target.value as ExpenseType })}>
                        {EXPENSE_TYPES.map((x) => <option key={x} value={x}>{t(`board.money.type.${x}`)}</option>)}
                    </select></label>
                <label className="field"><span className="field__label">{t('board.money.date')}</span>
                    <input className="input num" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></label>
                <label className="field board-form__wide"><span className="field__label">{t('board.money.title')}</span>
                    <input className="input" value={f.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} /></label>
                <label className="field board-form__wide"><span className="field__label">{t('board.money.paidBy')}</span>
                    <select className="input" value={f.paidBy} onChange={(e) => set({ paidBy: e.target.value })}>
                        {people.map((id) => <option key={id} value={id}>{name(id)}</option>)}
                    </select></label>
                <div className="field board-form__wide" role="group" aria-labelledby="split-label">
                    <span className="field__label" id="split-label">{t('board.money.splitWith')}</span>
                    <div className="chips">
                        {people.map((id) => (
                            <button key={id} type="button" className="chip" aria-pressed={f.splitWith.includes(id)}
                                onClick={() => set({ splitWith: f.splitWith.includes(id) ? f.splitWith.filter((x) => x !== id) : [...f.splitWith, id] })}>{name(id)}</button>
                        ))}
                    </div>
                    {ok && <span className="field__hint num">{t('board.money.each', { amount: formatMoney((amount * rate) / f.splitWith.length, trip.currency) })}</span>}
                </div>
            </div>
        </Sheet>
    );
};
