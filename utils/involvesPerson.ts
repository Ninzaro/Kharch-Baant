import { Transaction } from '../types';
import { calculateShares } from './calculations';

/** True when the person paid for this transaction or has a share of it. */
export function involvesPerson(t: Transaction, personId: string): boolean {
    if (t.paidById === personId) return true;
    if (t.payers?.some((p) => p.personId === personId && p.amount > 0)) return true;
    return (calculateShares(t).get(personId) ?? 0) > 0;
}
