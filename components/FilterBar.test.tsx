import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import FilterBar from './FilterBar';
import { Filter, Person, SortOption } from '../types';

const people: Person[] = [
    { id: 'a', name: 'Ninad Sapre', avatarUrl: '' },
    { id: 'b', name: 'Love Dewangan', avatarUrl: '' },
];

let latest: Filter = { tag: 'all' };
const Harness = () => {
    const [filters, setFilters] = useState<Filter>({ tag: 'all' });
    const [sort, setSort] = useState<SortOption>('date-desc');
    const [q, setQ] = useState('');
    latest = filters;
    return (
        <FilterBar
            filters={filters}
            onFilterChange={setFilters}
            sortOption={sort}
            onSortChange={setSort}
            searchQuery={q}
            onSearchChange={setQ}
            onDateFilterClick={() => {}}
            people={people}
            currentUserId="a"
        />
    );
};

describe('FilterBar filter by person', () => {
    it('lets you pick a person, with yourself marked as Me', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('button', { name: 'Toggle filters' }));
        const select = screen.getByRole('combobox', { name: 'Filter by person' });
        expect(screen.getByRole('option', { name: 'Me (Ninad Sapre)' })).toBeTruthy();
        fireEvent.change(select, { target: { value: 'b' } });
        expect(latest.person).toBe('b');
    });
});
