import { PUBLIC_INVITE_ORIGIN } from '../services/emailService';

export const APP_LINK = PUBLIC_INVITE_ORIGIN;

/** wa.me with no number opens WhatsApp and lets the sender pick the chat. */
export function whatsappShareUrl(text: string): string {
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

function firstName(name: string): string {
    const first = name.trim().split(/\s+/)[0];
    return first || name;
}

export function reminderMessage(opts: {
    debtorName: string;
    amountLabel: string;
    groupName?: string;
    appLink?: string;
}): string {
    const where = opts.groupName ? ` for ${opts.groupName}` : '';
    const link = opts.appLink ?? APP_LINK;
    return `Hi ${firstName(opts.debtorName)}, a quick reminder from Kharch-Baant: you owe me ${opts.amountLabel}${where}. You can settle up here: ${link}`;
}

export function groupBalancesMessage(opts: {
    groupName?: string;
    lines: { fromName: string; toName: string; amountLabel: string }[];
    appLink?: string;
}): string {
    const title = opts.groupName ? `Who pays whom in ${opts.groupName}:` : 'Who pays whom:';
    const body = opts.lines.map((l) => `• ${l.fromName} pays ${l.toName} ${l.amountLabel}`).join('\n');
    const link = opts.appLink ?? APP_LINK;
    return `${title}\n${body}\n\nSettle up in Kharch-Baant: ${link}`;
}
