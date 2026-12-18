import React from 'react';
import NumberFlow, { type Format } from '@number-flow/react';
import { formatCurrencySafe } from '../../utils/money';

interface MoneyProps {
  value: number;
  currency: string;
  /** Leave out to use the phone's own number style. */
  locale?: string;
  options?: Intl.NumberFormatOptions;
  className?: string;
}

function knownCurrency(currency: string, locale: string | undefined, options: Intl.NumberFormatOptions): boolean {
  try {
    new Intl.NumberFormat(locale, { ...options, style: 'currency', currency });
    return true;
  } catch {
    return false;
  }
}

/**
 * An amount whose digits roll to the new value when it changes.
 * Screen readers (and tests) read the plain formatted text; the rolling
 * number beside it is for the eye only.
 */
const Money: React.FC<MoneyProps> = ({ value, currency, locale, options = {}, className = '' }) => {
  const text = formatCurrencySafe(value, currency, options, locale);
  const safeValue = Number.isFinite(value) ? value : 0;
  return (
    <span className={`figures ${className}`}>
      <span className="sr-only">{text}</span>
      {knownCurrency(currency, locale, options) ? (
        <NumberFlow
          aria-hidden="true"
          value={safeValue}
          locales={locale}
          format={{ ...options, style: 'currency', currency } as Format}
          spinTiming={{ duration: 700, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' }}
        />
      ) : (
        <span aria-hidden="true">{text}</span>
      )}
    </span>
  );
};

export default Money;
