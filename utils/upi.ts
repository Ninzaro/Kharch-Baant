// UPI payment links (NPCI deep link spec): upi://pay?pa=…&pn=…&am=…&cu=INR&tn=…
// A UPI ID (VPA) is "handle@bank".
const UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$/;

export function normalizeUpiId(raw: string): string {
    return raw.trim().toLowerCase();
}

export function isValidUpiId(value: string): boolean {
    return UPI_ID_PATTERN.test(value);
}

/** Link that opens the phone's UPI app with payee, amount and note filled in. */
export function buildUpiPayLink(params: { upiId: string; name: string; amount: number; note?: string }): string {
    const query = new URLSearchParams({
        pa: params.upiId,
        pn: params.name,
        am: params.amount.toFixed(2),
        cu: 'INR',
    });
    if (params.note) query.set('tn', params.note.slice(0, 50));
    return `upi://pay?${query.toString()}`;
}

// UPI IDs typed in Settle Up are remembered on this device only, per person,
// so the next settle up with the same person is one tap. Nothing is uploaded.
const REMEMBERED_KEY = 'kb.upiIds';

const readRemembered = (): Record<string, string> => {
    try {
        const parsed = JSON.parse(localStorage.getItem(REMEMBERED_KEY) ?? '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
};

export function getRememberedUpiId(personId: string): string {
    const value = readRemembered()[personId];
    return typeof value === 'string' && isValidUpiId(value) ? value : '';
}

export function rememberUpiId(personId: string, upiId: string): void {
    try {
        localStorage.setItem(REMEMBERED_KEY, JSON.stringify({ ...readRemembered(), [personId]: upiId }));
    } catch {
        // Storage full or blocked: paying still works, it just isn't remembered.
    }
}
