import React, { useMemo, useState } from 'react';
import { Person, Transaction, Currency } from '../types';
import { formatMoney } from '../utils/money';
import {
    computeGroupStats,
    MIN_EXPENSES_FOR_TITLES,
    MIN_MEMBERS_FOR_TITLES,
    TITLE_COPY,
    TitleId,
} from '../utils/groupStats';
import Avatar from './Avatar';

const ROAST_MODE_KEY = 'kb.roastMode';

const TITLE_EMOJI: Record<TitleId, string> = {
    main_character: '🌟',
    group_atm: '🏧',
    saver: '🪙',
    big_ticket: '🎟️',
    hisaab_master: '📒',
    settle_speedster: '⚡',
    foodie: '🍕',
    wanderlust: '🧳',
    party_animal: '🎉',
    shopaholic: '🛍️',
    night_owl: '🦉',
    team_player: '🤝',
};

function readRoastMode(): boolean {
    try {
        return localStorage.getItem(ROAST_MODE_KEY) === 'on';
    } catch {
        return false;
    }
}

interface GroupStatsPanelProps {
    transactions: Transaction[];
    people: Person[];
    memberIds: string[];
    currency: Currency;
}

/** Fun group stats and one playful title per member. Everything is computed on the device. */
const GroupStatsPanel: React.FC<GroupStatsPanelProps> = ({ transactions, people, memberIds, currency }) => {
    const [roastMode, setRoastMode] = useState<boolean>(readRoastMode);
    const stats = useMemo(() => computeGroupStats(transactions, memberIds), [transactions, memberIds]);

    if (stats.expenseCount === 0) return null;

    const money = (n: number) => formatMoney(n, currency);
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? 'Someone';
    const personOf = (id: string) => people.find((p) => p.id === id);
    const statOf = (id: string) => stats.members.find((m) => m.personId === id);
    const shortDate = (d: string) =>
        new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

    const toggleRoast = () => {
        const next = !roastMode;
        setRoastMode(next);
        try {
            localStorage.setItem(ROAST_MODE_KEY, next ? 'on' : 'off');
        } catch {
            /* private mode: keep it for this session only */
        }
    };

    const highlights: { label: string; value: string; sub?: string }[] = [];
    if (stats.topCategory) {
        highlights.push({
            label: 'Top category',
            value: `${stats.topCategory.tag} ate ${stats.topCategory.percent}%`,
            sub: money(stats.topCategory.amount),
        });
    }
    if (stats.biggestExpense) {
        highlights.push({
            label: 'Biggest bill',
            value: money(stats.biggestExpense.amount),
            sub: stats.biggestExpense.description,
        });
    }
    if (stats.busiestDay) {
        highlights.push({ label: 'Busiest day', value: shortDate(stats.busiestDay.date), sub: money(stats.busiestDay.amount) });
    }
    highlights.push({ label: 'Per person', value: money(stats.perHead), sub: `${money(stats.dailyAverage)} a day` });

    const activeCount = stats.members.filter((m) => m.expenseCount > 0).length;

    return (
        <div className="space-y-4" data-testid="group-stats">
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-lg font-semibold text-foreground">Group vibes</h3>
                <button
                    type="button"
                    onClick={toggleRoast}
                    aria-pressed={roastMode}
                    data-html2canvas-ignore="true"
                    className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
                        roastMode
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-muted text-muted-foreground border-border hover:bg-foreground/5'
                    }`}
                >
                    {roastMode ? 'Roast mode on 🔥' : 'Roast mode off'}
                </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
                {highlights.map((h) => (
                    <div key={h.label} className="rounded-xl bg-card border border-border p-3 min-w-0">
                        <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">{h.label}</p>
                        <p className="text-base font-bold text-foreground truncate">{h.value}</p>
                        {h.sub && <p className="text-xs text-muted-foreground truncate">{h.sub}</p>}
                    </div>
                ))}
            </div>

            {stats.titles.length > 0 ? (
                <ul className="space-y-2">
                    {stats.titles.map(({ personId, titleId }) => {
                        const copy = TITLE_COPY[titleId][roastMode ? 'roast' : 'kind'];
                        const m = statOf(personId);
                        const person = personOf(personId);
                        return (
                            <li key={personId} className="flex items-center gap-3 rounded-xl bg-card border border-border p-3">
                                <Avatar person={person ?? { id: personId, name: nameOf(personId) }} size="sm" />
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm text-muted-foreground truncate">{nameOf(personId)}</p>
                                    <p className="text-base font-bold text-foreground truncate">
                                        {TITLE_EMOJI[titleId]} {copy.name}
                                    </p>
                                    <p className="text-xs text-muted-foreground truncate">{copy.line}</p>
                                </div>
                                {m && (
                                    <div className="text-right text-xs text-muted-foreground flex-shrink-0">
                                        <p>Paid {money(m.paid)}</p>
                                        <p>Share {money(m.share)}</p>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p className="text-sm text-muted-foreground rounded-xl bg-card border border-border p-3">
                    Member titles unlock at {MIN_EXPENSES_FOR_TITLES} expenses with {MIN_MEMBERS_FOR_TITLES} people in them.
                    You're at {stats.expenseCount} {stats.expenseCount === 1 ? 'expense' : 'expenses'} and {activeCount}{' '}
                    {activeCount === 1 ? 'person' : 'people'}.
                </p>
            )}
        </div>
    );
};

export default GroupStatsPanel;
