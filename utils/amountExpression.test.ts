import { describe, expect, it } from 'vitest';
import { evaluateAmountExpression, isAmountExpression } from './amountExpression';

describe('evaluateAmountExpression', () => {
    it('reads plain numbers', () => {
        expect(evaluateAmountExpression('450')).toBe(450);
        expect(evaluateAmountExpression('99.5')).toBe(99.5);
        expect(evaluateAmountExpression('1,200')).toBe(1200);
    });

    it('adds, subtracts, multiplies and divides with the usual order', () => {
        expect(evaluateAmountExpression('450+230')).toBe(680);
        expect(evaluateAmountExpression('1000-250')).toBe(750);
        expect(evaluateAmountExpression('120×3')).toBe(360);
        expect(evaluateAmountExpression('100+20*3')).toBe(160);
        expect(evaluateAmountExpression('(100+20)*3')).toBe(360);
    });

    it('rounds to the paisa', () => {
        expect(evaluateAmountExpression('1000/3')).toBe(333.33);
        expect(evaluateAmountExpression('0.1+0.2')).toBe(0.3);
    });

    it('ignores a trailing operator while typing', () => {
        expect(evaluateAmountExpression('450+')).toBe(450);
    });

    it('rejects text it cannot read', () => {
        expect(evaluateAmountExpression('')).toBeNull();
        expect(evaluateAmountExpression('abc')).toBeNull();
        expect(evaluateAmountExpression('10/0')).toBeNull();
        expect(evaluateAmountExpression('(5+2')).toBeNull();
        expect(evaluateAmountExpression('1..2')).toBeNull();
    });
});

describe('isAmountExpression', () => {
    it('spots a sum', () => {
        expect(isAmountExpression('450+230')).toBe(true);
        expect(isAmountExpression('450')).toBe(false);
    });
});
