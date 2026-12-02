// Financial computation engine tests (pure; no DB). node supabase/tests/finance_test.mjs
import { amortize, debtService, netProceeds, dscr, runwayMonths, breakEven, cashFlowProjection, applyScenario } from '../../api/_lib/finance.js';
let pass = 0, fail = 0;
const ok = (n, c, x) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}: ${n}${x ? '  — ' + x : ''}`); };

// 1. Standard amortization $10,000 @ 6% APR / 12 months.
const a = amortize({ principalCents: 1000000, annualRatePct: 6, termMonths: 12 });
ok('amort 12 payments', a.schedule.length === 12, 'got ' + a.schedule.length);
ok('amort clears to zero', a.schedule[a.schedule.length - 1].endBalanceCents === 0);
ok('amort principal sums to loan', a.summary.totalPrincipalCents === 1000000, 'got ' + a.summary.totalPrincipalCents);
ok('amort totalPaid = principal + interest', a.summary.totalPaidCents === a.summary.totalPrincipalCents + a.summary.totalInterestCents);
ok('amort interest in sane range (~$325)', a.summary.totalInterestCents > 30000 && a.summary.totalInterestCents < 35000, '$' + (a.summary.totalInterestCents / 100).toFixed(2));
ok('amort balance strictly decreasing', a.schedule.every((r, i) => i === 0 || r.endBalanceCents < a.schedule[i - 1].endBalanceCents));
ok('amort level payment ~ $860.66', Math.abs(a.summary.levelPaymentCents - 86066) <= 5, a.summary.levelPaymentCents);

// 2. Zero-rate loan: exact division, no interest.
const z = amortize({ principalCents: 120000, annualRatePct: 0, termMonths: 12 });
ok('zero-rate payment = $100.00', z.summary.levelPaymentCents === 10000, z.summary.levelPaymentCents);
ok('zero-rate total interest = 0', z.summary.totalInterestCents === 0);
ok('zero-rate clears to zero', z.schedule[z.schedule.length - 1].endBalanceCents === 0);

// 3. Interest-only first 3 months (balance unchanged during IO).
const io = amortize({ principalCents: 1000000, annualRatePct: 6, termMonths: 12, interestOnlyMonths: 3 });
ok('IO months keep balance constant', io.schedule.slice(0, 3).every((r) => r.endBalanceCents === 1000000 && r.principalCents === 0));
ok('IO still clears to zero', io.schedule[io.schedule.length - 1].endBalanceCents === 0);

// 4. Extra principal shortens the term.
const ex = amortize({ principalCents: 1000000, annualRatePct: 6, termMonths: 12, extraPaymentCents: 20000 });
ok('extra principal shortens term (<12 mo)', ex.schedule.length < 12, 'got ' + ex.schedule.length);
ok('extra principal clears to zero', ex.schedule[ex.schedule.length - 1].endBalanceCents === 0);

// 5. Deferment capitalizes interest (balance grows during defer).
const df = amortize({ principalCents: 1000000, annualRatePct: 12, termMonths: 12, deferMonths: 2 });
ok('deferment capitalizes interest', df.schedule[0].endBalanceCents > 1000000 && df.schedule[0].principalCents === 0);
ok('deferment still clears to zero', df.schedule[df.schedule.length - 1].endBalanceCents === 0);

// 6. Derived metrics.
const ds = debtService(1000000, 6, 12);
ok('debtService monthly matches amortize', ds.monthlyCents === a.summary.levelPaymentCents && ds.annualCents === ds.monthlyCents * 12);
ok('netProceeds subtracts fees', netProceeds(1000000, 2500) === 997500);
ok('dscr computed', dscr(150000, 100000) === 1.5);
ok('dscr null when no debt service', dscr(150000, 0) === null);
ok('runway months', runwayMonths(1000000, 200000) === 5);
ok('runway null on non-positive burn', runwayMonths(1000000, 0) === null);
const be = breakEven({ fixedCostsCents: 1000000, pricePerUnitCents: 5000, variableCostPerUnitCents: 3000 });
ok('break-even units (ceil)', be.units === 500, 'got ' + be.units);
ok('break-even non-positive margin → null', breakEven({ fixedCostsCents: 100, pricePerUnitCents: 100, variableCostPerUnitCents: 100 }).units === null);

// 7. Cash-flow projection + scenarios.
const cf = cashFlowProjection({ openingCents: 500000, inflowsCents: [100000, 100000], outflowsCents: [150000, 150000] });
ok('cashflow closing chains', cf[0].closingCents === 450000 && cf[1].closingCents === 400000);
const sc = applyScenario([100000], [100000], 'conservative');
ok('scenario scales inflow/outflow', sc.inflowsCents[0] === 80000 && sc.outflowsCents[0] === 110000);

console.log(`\n== finance engine: ${pass} passed, ${fail} failed ==`);
process.exit(fail ? 1 : 0);
