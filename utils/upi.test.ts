import { describe, expect, it } from 'vitest';
import { buildUpiPayLink, getRememberedUpiId, isValidUpiId, normalizeUpiId, rememberUpiId } from './upi';

describe('upi', () => {
    it('accepts common UPI IDs and rejects others', () => {
        expect(isValidUpiId('ninad.sapre@okhdfcbank')).toBe(true);
        expect(isValidUpiId('9876543210@ybl')).toBe(true);
        expect(isValidUpiId('no-at-sign')).toBe(false);
        expect(isValidUpiId('a@b')).toBe(false);
        expect(isValidUpiId('two@@ybl')).toBe(false);
        expect(normalizeUpiId('  Ninad@OKSBI ')).toBe('ninad@oksbi');
    });

    it('builds a pay link with two-decimal amount and encoded name', () => {
        const link = buildUpiPayLink({ upiId: 'ninad@oksbi', name: 'Ninad Sapre', amount: 1031, note: 'KanhaTigers settle up' });
        expect(link.startsWith('upi://pay?')).toBe(true);
        const q = new URLSearchParams(link.slice('upi://pay?'.length));
        expect(q.get('pa')).toBe('ninad@oksbi');
        expect(q.get('pn')).toBe('Ninad Sapre');
        expect(q.get('am')).toBe('1031.00');
        expect(q.get('cu')).toBe('INR');
        expect(q.get('tn')).toBe('KanhaTigers settle up');
    });

    it('remembers UPI IDs per person on this device', () => {
        localStorage.removeItem('kb.upiIds');
        expect(getRememberedUpiId('p1')).toBe('');
        rememberUpiId('p1', 'ajay@ybl');
        rememberUpiId('p2', 'ninad@oksbi');
        expect(getRememberedUpiId('p1')).toBe('ajay@ybl');
        expect(getRememberedUpiId('p2')).toBe('ninad@oksbi');
        localStorage.setItem('kb.upiIds', 'not json');
        expect(getRememberedUpiId('p1')).toBe('');
    });
});
