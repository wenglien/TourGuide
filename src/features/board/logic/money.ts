import type { TripExpense } from '../model';

/** Currencies people settle in whole units. */
const WHOLE = new Set(['TWD', 'JPY', 'KRW', 'VND', 'IDR', 'HUF']);
export const CURRENCIES = ['TWD', 'JPY', 'KRW', 'USD', 'EUR', 'GBP', 'HKD', 'CNY', 'THB', 'SGD', 'MYR', 'VND', 'AUD'];

const unit = (currency: string) => (WHOLE.has(currency) ? 1 : 100);

export const formatMoney = (amount: number, currency: string) =>
    `${currency === 'TWD' ? 'NT$' : currency} ${amount.toLocaleString('en-US', {
        minimumFractionDigits: 0, maximumFractionDigits: WHOLE.has(currency) ? 0 : 2,
    })}`;

export interface Transfer { from: string; to: string; amount: number }

export interface Settlement {
    total: number;
    paid: Record<string, number>;
    share: Record<string, number>;
    transfers: Transfer[];
}

/** Everything is added up in whole minor units, so balances always sum to exactly zero. */
export function settle(expenses: TripExpense[], currency: string): Settlement {
    const u = unit(currency);
    const balance: Record<string, number> = {};
    const paid: Record<string, number> = {};
    const share: Record<string, number> = {};
    let total = 0;
    const add = (rec: Record<string, number>, id: string, n: number) => { rec[id] = (rec[id] || 0) + n; };

    for (const e of expenses) {
        const amount = Math.round(e.amount * e.rate * u);
        const people = [...new Set(e.splitWith)].sort();
        if (!(amount > 0) || !people.length) continue;
        const each = Math.floor(amount / people.length);
        const rest = amount - each * people.length;
        // Rotate who takes the odd units, so the same person doesn't always pay them.
        const shift = [...e.id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % people.length;
        people.forEach((id, i) => {
            const part = each + ((i + shift) % people.length < rest ? 1 : 0);
            add(balance, id, -part);
            if (e.kind === 'spend') add(share, id, part);
        });
        add(balance, e.paidBy, amount);
        if (e.kind === 'spend') { add(paid, e.paidBy, amount); total += amount; }
    }

    const owed = Object.entries(balance).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, n }));
    const owing = Object.entries(balance).filter(([, n]) => n < 0).sort((a, b) => a[1] - b[1]).map(([id, n]) => ({ id, n: -n }));
    const transfers: Transfer[] = [];
    while (owed.length && owing.length) {
        const n = Math.min(owed[0].n, owing[0].n);
        transfers.push({ from: owing[0].id, to: owed[0].id, amount: n / u });
        owed[0].n -= n;
        owing[0].n -= n;
        if (!owed[0].n) owed.shift();
        if (!owing[0].n) owing.shift();
    }
    const major = (rec: Record<string, number>) => Object.fromEntries(Object.entries(rec).map(([k, n]) => [k, n / u]));
    return { total: total / u, paid: major(paid), share: major(share), transfers };
}
