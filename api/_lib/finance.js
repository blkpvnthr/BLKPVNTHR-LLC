/**
 * Decimal-safe financial computation engine. ALL monetary values are integer cents;
 * rates are percentages (e.g. 6.5 = 6.5% APR). Rounding convention: round-half-up to
 * the nearest cent per period (Math.round); the FINAL payment is adjusted to zero the
 * balance exactly so rounding drift never accumulates. Floating point is used only for
 * the periodic rate factor — every persisted/returned money value is an integer cent.
 * Results are illustrative estimates unless derived from verified contractual terms.
 */

const cents = (n) => Math.round(n); // half-up to the nearest cent
const monthlyRate = (annualRatePct) => Number(annualRatePct || 0) / 100 / 12;

/**
 * Fixed-rate amortization with optional fees, interest-only, deferment (interest
 * capitalized), and extra principal (shortens the term). Returns the schedule + summary.
 */
export function amortize(opts) {
  const principal = Math.max(0, Math.round(opts.principalCents || 0));
  const n = Math.max(0, Math.round(opts.termMonths || 0));
  const r = monthlyRate(opts.annualRatePct);
  const fees = Math.max(0, Math.round(opts.feesCents || 0));
  const extra = Math.max(0, Math.round(opts.extraPaymentCents || 0));
  const ioMonths = Math.max(0, Math.round(opts.interestOnlyMonths || 0));
  const deferMonths = Math.max(0, Math.round(opts.deferMonths || 0));

  const schedule = [];
  if (principal === 0 || n === 0) {
    return { schedule, summary: emptySummary(principal, fees) };
  }

  let balance = principal;
  let month = 0;

  // Deferment: no payment; interest accrues and capitalizes into the balance.
  for (let i = 0; i < deferMonths; i++) {
    month++;
    const interest = cents(balance * r);
    const start = balance;
    balance += interest;
    schedule.push(row(month, start, 0, interest, 0, balance, 'deferred'));
  }

  // Amortizing periods begin after any interest-only period.
  const amortMonths = Math.max(1, n - ioMonths - deferMonths);
  const levelPayment =
    r === 0 ? cents(balance / amortMonths) : cents((balance * r) / (1 - Math.pow(1 + r, -amortMonths)));

  // Interest-only period.
  for (let i = 0; i < ioMonths && balance > 0; i++) {
    month++;
    const interest = cents(balance * r);
    schedule.push(row(month, balance, interest, interest, 0, balance, 'interest_only'));
  }

  // Amortization (+ extra principal). Capped at the amortizing-period count; the last
  // scheduled period (or an early payoff from extra principal) clears the balance
  // exactly, so rounding drift is absorbed by the final payment and the term is exact.
  for (let i = 0; i < amortMonths && balance > 0; i++) {
    month++;
    const interest = cents(balance * r);
    const principalPart = levelPayment - interest + extra;
    const isLast = i === amortMonths - 1;
    if (isLast || principalPart >= balance) {
      const payment = balance + interest; // final payment clears the balance exactly
      schedule.push(row(month, balance, payment, interest, balance, 0, 'final'));
      balance = 0;
      break;
    }
    const start = balance;
    balance -= principalPart;
    schedule.push(row(month, start, levelPayment + extra, interest, principalPart, balance, 'scheduled'));
  }

  const totalInterest = schedule.reduce((s, x) => s + x.interestCents, 0);
  const totalPrincipal = schedule.reduce((s, x) => s + x.principalCents, 0);
  const totalPaid = schedule.reduce((s, x) => s + x.paymentCents, 0);
  return {
    schedule,
    summary: {
      principalCents: principal,
      levelPaymentCents: levelPayment,
      finalPaymentCents: schedule.length ? schedule[schedule.length - 1].paymentCents : 0,
      months: schedule.length,
      totalInterestCents: totalInterest,
      totalPrincipalCents: totalPrincipal,
      totalPaidCents: totalPaid,
      feesCents: fees,
      netProceedsCents: principal - fees,
      totalBorrowingCostCents: totalInterest + fees
    }
  };
}

function row(month, start, payment, interest, principal, end, kind) {
  return {
    month,
    startBalanceCents: start,
    paymentCents: Math.round(payment),
    interestCents: Math.round(interest),
    principalCents: Math.round(principal),
    endBalanceCents: end,
    kind
  };
}
function emptySummary(principal, fees) {
  return {
    principalCents: principal, levelPaymentCents: 0, finalPaymentCents: 0, months: 0,
    totalInterestCents: 0, totalPrincipalCents: 0, totalPaidCents: 0, feesCents: fees,
    netProceedsCents: principal - fees, totalBorrowingCostCents: fees
  };
}

/** Level monthly + annual debt service for a fixed-rate loan. */
export function debtService(principalCents, annualRatePct, termMonths) {
  const { summary } = amortize({ principalCents, annualRatePct, termMonths });
  return { monthlyCents: summary.levelPaymentCents, annualCents: summary.levelPaymentCents * 12 };
}

export const netProceeds = (principalCents, feesCents) => Math.round(principalCents || 0) - Math.round(feesCents || 0);

/** Debt-service coverage ratio (NOI / annual debt service), 3 decimals; null if no debt service. */
export function dscr(noiCents, annualDebtServiceCents) {
  if (!annualDebtServiceCents) return null;
  return Math.round((Number(noiCents) / Number(annualDebtServiceCents)) * 1000) / 1000;
}

/** Operating runway in months (cash / monthly burn), 1 decimal; null if burn <= 0. */
export function runwayMonths(cashCents, monthlyBurnCents) {
  if (!monthlyBurnCents || monthlyBurnCents <= 0) return null;
  return Math.round((Number(cashCents) / Number(monthlyBurnCents)) * 10) / 10;
}

/** Break-even unit count + revenue at break-even. */
export function breakEven({ fixedCostsCents, pricePerUnitCents, variableCostPerUnitCents }) {
  const margin = Math.round(pricePerUnitCents || 0) - Math.round(variableCostPerUnitCents || 0);
  if (margin <= 0) return { units: null, revenueCents: null, note: 'non-positive contribution margin' };
  const units = Math.ceil(Math.round(fixedCostsCents || 0) / margin);
  return { units, revenueCents: units * Math.round(pricePerUnitCents || 0) };
}

/** Monthly cash-flow projection. inflows/outflows are per-month arrays of cents. */
export function cashFlowProjection({ openingCents = 0, inflowsCents = [], outflowsCents = [], horizon }) {
  const months = horizon || Math.max(inflowsCents.length, outflowsCents.length);
  const out = [];
  let bal = Math.round(openingCents);
  for (let m = 0; m < months; m++) {
    const inflow = Math.round(inflowsCents[m] || 0);
    const outflow = Math.round(outflowsCents[m] || 0);
    const open = bal;
    bal = open + inflow - outflow;
    out.push({ month: m + 1, openingCents: open, inflowCents: inflow, outflowCents: outflow, closingCents: bal });
  }
  return out;
}

/** Scenario multipliers applied to inflow/outflow assumptions. */
export const SCENARIOS = {
  conservative: { inflow: 0.8, outflow: 1.1 },
  baseline: { inflow: 1.0, outflow: 1.0 },
  growth: { inflow: 1.2, outflow: 1.05 }
};
export function applyScenario(inflowsCents, outflowsCents, type) {
  const s = SCENARIOS[type] || SCENARIOS.baseline;
  return {
    inflowsCents: inflowsCents.map((v) => Math.round(v * s.inflow)),
    outflowsCents: outflowsCents.map((v) => Math.round(v * s.outflow))
  };
}

export const HORIZONS = [12, 24, 36, 60];
