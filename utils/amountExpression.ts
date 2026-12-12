/**
 * Works out a simple sum typed in the amount box, like "450+230" or "1200/3".
 * Supports + - * / (and × ÷), decimals and brackets. No eval.
 * A trailing operator ("450+") is ignored so the total stays visible while typing.
 * Returns null when the text isn't a sum we can read.
 */
export function evaluateAmountExpression(input: string): number | null {
    const text = input
        .replace(/×/g, '*')
        .replace(/÷/g, '/')
        .replace(/−/g, '-')
        .replace(/,/g, '')
        .replace(/\s+/g, '')
        .replace(/[+\-*/]+$/, '');
    if (text === '' || !/^[\d.+\-*/()]+$/.test(text)) return null;

    let pos = 0;
    const peek = () => text[pos];

    const parseNumber = (): number | null => {
        const match = /^\d*\.?\d*/.exec(text.slice(pos));
        const raw = match ? match[0] : '';
        if (raw === '' || raw === '.') return null;
        pos += raw.length;
        return Number(raw);
    };

    const parseFactor = (): number | null => {
        if (peek() === '-') {
            pos++;
            const v = parseFactor();
            return v === null ? null : -v;
        }
        if (peek() === '(') {
            pos++;
            const v = parseSum();
            if (v === null || peek() !== ')') return null;
            pos++;
            return v;
        }
        return parseNumber();
    };

    const parseProduct = (): number | null => {
        let value = parseFactor();
        while (value !== null && (peek() === '*' || peek() === '/')) {
            const op = text[pos++];
            const right = parseFactor();
            if (right === null) return null;
            if (op === '/' && right === 0) return null;
            value = op === '*' ? value * right : value / right;
        }
        return value;
    };

    function parseSum(): number | null {
        let value = parseProduct();
        while (value !== null && (peek() === '+' || peek() === '-')) {
            const op = text[pos++];
            const right = parseProduct();
            if (right === null) return null;
            value = op === '+' ? value + right : value - right;
        }
        return value;
    }

    const result = parseSum();
    if (result === null || pos !== text.length || !Number.isFinite(result)) return null;
    return Math.round(result * 100) / 100;
}

/** True when the text holds an operator, so the form can show "= ₹680". */
export function isAmountExpression(input: string): boolean {
    return /\d\s*[+\-*/×÷−]/.test(input);
}
