import React from 'react';
import { Group, Person, GROUP_TYPES } from '../types';
import Avatar from './Avatar';

interface GroupListProps {
    groups: Group[];
    people: Person[];
    selectedGroupId: string | null;
    onSelectGroup: (groupId: string) => void;
    onGoHome: () => void;
    onAddGroup?: () => void;
}

const GroupListItem: React.FC<{
    group: Group;
    people: Person[];
    isSelected: boolean;
    onSelect: () => void;
}> = ({ group, people, isSelected, onSelect }) => {
    const members = people.filter(p => group.members.includes(p.id));
    const typeLabel = GROUP_TYPES.find(option => option.value === group.groupType)?.label || 'Other';
    const tripRange = group.tripStartDate && group.tripEndDate
        ? `${new Date(group.tripStartDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - ${new Date(group.tripEndDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
        : null;

    return (
        <li className="mb-2">
            <button
                onClick={onSelect}
                className={`w-full text-left p-3 rounded-lg transition-colors flex flex-col border ${
                    isSelected
                        ? 'bg-primary/10 border-primary/30'
                        : 'border-transparent hover:bg-muted/60'
                }`}
            >
                <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">{group.name}</span>
                    {tripRange && (
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-border">{tripRange}</span>
                    )}
                </div>
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground mt-1">{typeLabel}</span>
                <div className="flex items-center mt-2 -space-x-2">
                    {members.slice(0, 4).map(member => (
                       <Avatar key={member.id} id={member.id} name={member.name} avatarUrl={member.avatarUrl} size="sm" />
                    ))}
                    {members.length > 4 && (
                        <div className="h-6 w-6 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground ring-2 ring-background">
                            +{members.length - 4}
                        </div>
                    )}
                </div>
            </button>
        </li>
    );
};


const GroupList: React.FC<GroupListProps> = ({ groups, people, selectedGroupId, onSelectGroup, onGoHome, onAddGroup }) => {
    return (
        <div className="bg-card border-r border-border text-foreground w-64 p-4 flex-col hidden md:flex">
            <h1 className="text-2xl font-extrabold tracking-tight mb-6 cursor-pointer text-foreground" onClick={onGoHome}>SplitFool<span className="text-primary">.</span></h1>
            <nav className="flex-grow">
                 <button
                    type="button"
                    onClick={onGoHome}
                    className="w-full text-left p-3 rounded-lg transition-colors flex items-center gap-3 mb-4 font-semibold bg-muted hover:bg-muted/80 text-foreground border border-border"
                >
                    <span>Dashboard</span>
                </button>
                <ul>
                    {groups.length === 0 && (
                        <li className="px-3 py-2 text-sm text-muted-foreground">No groups yet</li>
                    )}
                    {groups.map(group => (
                        <GroupListItem
                            key={group.id}
                            group={group}
                            people={people}
                            isSelected={selectedGroupId === group.id}
                            onSelect={() => onSelectGroup(group.id)}
                        />
                    ))}
                </ul>
            </nav>
            {onAddGroup && (
            <button
                type="button"
                onClick={onAddGroup}
                className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold py-2.5 px-4 rounded-full transition-transform active:scale-[0.97] mt-4"
            >
                Add group
            </button>
            )}
        </div>
    );
};

export default GroupList;
