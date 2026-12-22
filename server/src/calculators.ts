// Indicative EMI, fixed deposit and recurring deposit calculators.
// The same routes serve signed-in staff (/api/calculators) and signed-in customers (/api/portal/calculators);
// whoever mounts this router must put a sign-in check in front of it. Nothing is stored.
import {Router} from 'express';
import {z} from 'zod';
import {indicativeEmi, indicativeFd, indicativeRd} from './calculations.js';

const emiSchema = z.object({principal: z.number().positive().max(1000000000), annualPercent: z.number().min(0).max(100), months: z.number().int().min(1).max(600)}).strict();
const depositSchema = z.object({amount: z.number().positive().max(1000000000), annualPercent: z.number().min(0).max(100), months: z.number().int().min(1).max(600)}).strict();
const round = (value: number) => Math.round(value * 100) / 100;

export function calculatorRouter() {
  const r = Router();
  r.post('/emi', (req, res) => {
    const result = emiSchema.safeParse(req.body);
    if (!result.success) { res.status(400).json({error: 'Invalid calculator inputs'}); return; }
    const {principal, annualPercent, months} = result.data;
    const emi = indicativeEmi(principal, annualPercent, months);
    res.json({monthlyPayment: round(emi), totalPayment: round(emi * months), totalInterest: round(emi * months - principal), disclaimer: 'Indicative estimate only; actual schedule depends on product rules and rounding.'});
  });
  r.post('/:kind', (req, res) => {
    const kind = req.params.kind;
    if (kind !== 'fd' && kind !== 'rd') { res.status(404).json({error: 'Calculator not found'}); return; }
    const parsed = depositSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({error: 'Invalid calculator inputs'}); return; }
    const {amount, annualPercent, months} = parsed.data;
    const principal = kind === 'fd' ? amount : amount * months;
    const maturity = kind === 'fd' ? indicativeFd(amount, annualPercent, months) : indicativeRd(amount, annualPercent, months);
    res.json({principal: round(principal), interest: round(maturity - principal), maturity: round(maturity), assumptions: kind === 'fd' ? 'Monthly compounding; no withdrawals, tax or fees.' : 'Equal deposits at the end of each month; monthly compounding; no missed payments, tax or fees.', disclaimer: 'Indicative estimate only, not a product quote or posted schedule. Actual terms, dates, taxes and rounding may change the result.'});
  });
  return r;
}
