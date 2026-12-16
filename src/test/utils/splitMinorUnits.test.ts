import { describe, it, expect } from 'vitest'
import { splitMinorUnits, materializeSplit, calculateGroupBalances } from '../../../utils/calculations'
import { toMinorUnits } from '../../../utils/money'
import { Transaction } from '../../../types'

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe('splitMinorUnits', () => {
  it('splits Rs 100 three ways with the extra paisa to the first person', () => {
    expect(splitMinorUnits(10000, [1, 1, 1])).toEqual([3334, 3333, 3333])
  })

  it('gives leftover paise to the largest remainders, ties in order', () => {
    // 1000 paise by 1:2:2 -> 200, 400, 400 exactly
    expect(splitMinorUnits(1000, [1, 2, 2])).toEqual([200, 400, 400])
    // 1001 paise by 1:2:2 -> raw 200.2, 400.4, 400.4 -> one leftover to the second
    expect(splitMinorUnits(1001, [1, 2, 2])).toEqual([200, 401, 400])
  })

  it('handles decimal shares exactly', () => {
    expect(splitMinorUnits(1000, [1.5, 1.5, 0.5])).toEqual([429, 428, 143])
  })

  it('splits by percentage against 100', () => {
    expect(splitMinorUnits(10000, [33.33, 33.33, 33.34], 100)).toEqual([3333, 3333, 3334])
  })

  it('does not lose a paisa where float math would', () => {
    // 0.29 * 100 is 28.999999999999996 in floating point
    expect(splitMinorUnits(29, [1])).toEqual([29])
    expect(splitMinorUnits(58, [1, 1])).toEqual([29, 29])
  })

  it('always sums to the amount', () => {
    for (let amount = 1; amount < 600; amount += 7) {
      for (const weights of [[1, 1, 1], [3, 1, 2], [0.5, 2.25, 1], [1, 1, 1, 1, 1, 1, 1]]) {
        expect(sum(splitMinorUnits(amount, weights))).toBe(amount)
      }
    }
  })

  it('returns zeros when the weights total zero', () => {
    expect(splitMinorUnits(100, [0, 0])).toEqual([0, 0])
  })
})

describe('balances in whole paise', () => {
  const tx = (id: string, amount: number, paidBy: string, mode: Transaction['split']['mode'], participants: [string, number][]): Transaction => ({
    id,
    groupId: 'g',
    description: id,
    amount,
    paidById: paidBy,
    date: '2026-12-11',
    tag: 'Other',
    split: { mode, participants: participants.map(([personId, value]) => ({ personId, value })) },
  } as unknown as Transaction)

  it('keeps every balance a whole number of paise, matching settle-up', () => {
    const transactions = [
      tx('t1', 100, 'A', 'equal', [['A', 0], ['B', 0], ['C', 0]]),
      tx('t2', 10, 'B', 'shares', [['A', 1], ['B', 1], ['C', 1]]),
      tx('t3', 7.77, 'C', 'percentage', [['A', 33.33], ['B', 33.33], ['C', 33.34]]),
    ]
    const balances = calculateGroupBalances(transactions)
    // t1 splits 3334/3333/3333, t2 334/333/333, t3 (7.77 by 33.33/33.33/33.34%) 259 each
    expect(toMinorUnits(balances.get('A')!)).toBe(10000 - 3334 - 334 - 259)
    expect(toMinorUnits(balances.get('B')!)).toBe(1000 - 3333 - 333 - 259)
    expect(toMinorUnits(balances.get('C')!)).toBe(777 - 3333 - 333 - 259)
    expect(sum([...balances.values()].map(toMinorUnits))).toBe(0)
  })

  it('shows the same per-person amounts the form previews', () => {
    const m = materializeSplit('shares', 1000, [
      { personId: 'A', value: 2 },
      { personId: 'B', value: 1 },
    ])
    expect(m.get('A')).toBe(666.67)
    expect(m.get('B')).toBe(333.33)
  })
})

describe('splitMinorUnits with bad weights from old rows', () => {
  it('splits by a huge share weight instead of throwing', () => {
    const out = splitMinorUnits(10000, [1e21, 1e21])
    expect(out).toEqual([5000, 5000])
  })

  it('treats NaN or text weights as nothing instead of throwing', () => {
    const out = splitMinorUnits(10000, [NaN, 1, 'NaN' as unknown as number])
    expect(out).toEqual([0, 10000, 0])
  })
})
