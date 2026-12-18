import React, { useMemo } from 'react';
import { Group, Transaction, Person, GROUP_TYPES } from '../types';
import Avatar from './Avatar';
import { calculateGroupBalances } from '../utils/calculations';
import Money from './ui/Money';

interface GroupSummaryCardProps {
    group: Group;
    transactions: Transaction[];
    people: Person[];
    currentUserId: string;
    onSelectGroup: (groupId: string) => void;
}

const GroupSummaryCard: React.FC<GroupSummaryCardProps> = ({ group, transactions, people, currentUserId, onSelectGroup }) => {
    
    const { userBalance } = useMemo(() => {
        const balances = calculateGroupBalances(transactions);
        return { userBalance: balances.get(currentUserId) ?? 0 };
    }, [transactions, currentUserId]);

    const money = (amount: number) => (
        <Money value={amount} currency={group.currency} locale="en-US" options={{ signDisplay: 'auto' }} />
    );

    // Safety check: ensure group.members exists and is an array
    const members = people.filter(p => (group.members || []).includes(p.id));

    const groupTypeLabel = useMemo(() => {
        return GROUP_TYPES.find(option => option.value === group.groupType)?.label || 'Other';
    }, [group.groupType]);

    const tripRange = useMemo(() => {
        if (!group.tripStartDate || !group.tripEndDate) return '';
        const start = new Date(group.tripStartDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        const end = new Date(group.tripEndDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        return `${start} - ${end}`;
    }, [group.tripStartDate, group.tripEndDate]);

    let balanceText: React.ReactNode = "You are settled up";
    let balanceColor = "text-muted-foreground";

    if (userBalance > 0.01) {
        balanceText = <>You are owed {money(userBalance)}</>;
        balanceColor = "text-success";
    } else if (userBalance < -0.01) {
        balanceText = <>You owe {money(Math.abs(userBalance))}</>;
        balanceColor = "text-destructive";
    }

    return (
        <button 
            onClick={() => onSelectGroup(group.id)}
            className="bg-card p-5 rounded-2xl shadow-sm text-left w-full h-full flex flex-col justify-between hover:bg-muted/40 border border-border transition-[transform,background-color] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <div>
                <div className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground truncate">{group.name}</h3>
                        {tripRange && (
                            <span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-1 rounded-full border border-border">
                                {tripRange}
                            </span>
                        )}
                    </div>
                    <span className="text-xs uppercase tracking-wide text-muted-foreground">{groupTypeLabel}</span>
                </div>
                <div className="flex items-center mt-3 -space-x-2">
                    {members.slice(0, 5).map(member => (
                       <Avatar key={member.id} id={member.id} name={member.name} avatarUrl={member.avatarUrl} size="md" />
                    ))}
                    {members.length > 5 && (
                        <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground ring-2 ring-card">
                            +{members.length - 5}
                        </div>
                    )}
                </div>
            </div>
            <div className="mt-4 pt-4 border-t border-border">
                <p className={`font-semibold ${balanceColor}`}>{balanceText}</p>
            </div>
        </button>
    );
};

export default GroupSummaryCard;
