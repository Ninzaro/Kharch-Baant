import { describe, expect, it } from 'vitest';
import { groupBalancesMessage, reminderMessage, whatsappShareUrl } from './whatsappReminder';

describe('whatsappReminder', () => {
  it('builds a friendly reminder with the first name, amount and group', () => {
    expect(
      reminderMessage({ debtorName: 'Ajay Kumar', amountLabel: '₹250.00', groupName: 'Goa trip', appLink: 'https://x.test' }),
    ).toBe('Hi Ajay, a quick reminder from Kharch-Baant: you owe me ₹250.00 for Goa trip. You can settle up here: https://x.test');
  });

  it('lists every payment for the group chat', () => {
    const text = groupBalancesMessage({
      groupName: 'Flat',
      lines: [
        { fromName: 'Ajay', toName: 'Ninad', amountLabel: '₹100.00' },
        { fromName: 'Love', toName: 'Ninad', amountLabel: '₹50.00' },
      ],
      appLink: 'https://x.test',
    });
    expect(text).toBe('Who pays whom in Flat:\n• Ajay pays Ninad ₹100.00\n• Love pays Ninad ₹50.00\n\nSettle up in Kharch-Baant: https://x.test');
  });

  it('encodes the text for wa.me without a phone number', () => {
    expect(whatsappShareUrl('a b&c')).toBe('https://wa.me/?text=a%20b%26c');
  });
});
