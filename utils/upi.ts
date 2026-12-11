// UPI payment links (NPCI deep link spec): upi://pay?pa=…&pn=…&am=…&cu=INR&tn=…
// A UPI ID (VPA) is "handle@bank". Same rule as the people_upi_id_format check.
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
