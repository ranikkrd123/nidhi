import {describe,it,expect} from 'vitest';
import {productConfig} from './loan-product-schema.js';
import {previewSchedule} from './loan-preview.js';
const config=productConfig.parse({name:'Fictional Test',category:'Personal Loan',description:'',notes:'',branchIds:[1],customerType:'INDIVIDUAL',minAge:18,maxAge:70,currency:'INR',minAmount:'100.00',maxAmount:'100000.00',defaultAmount:'1000.00',minTenure:1,maxTenure:36,defaultTenure:12,interestMethod:'FLAT',annualRate:'12',rateConvention:'ANNUAL',interestFrequency:'MONTHLY',rounding:'HALF_UP',repaymentFrequency:'MONTHLY',firstRepayment:'ONE_PERIOD',gracePeriods:0,dueDatePolicy:'SAME_DAY_CLAMP_MONTH_END',fees:[],penalty:{kind:'NONE',value:'0',basis:'NONE',graceDays:0,maximum:null},eligibility:{minMonthlyIncome:'0',minExperienceMonths:0,requiredKyc:'NONE',requiredDocuments:[],minCreditScore:null,existingLoanRestriction:'',customConditions:''},approval:{levels:[{role:'ADMIN',permission:'loan_products.approve'}],branchManagerRequired:false,finalRole:'ADMIN',makerChecker:true}});
describe('loan product preview',()=>{
 it('calculates flat monthly interest and adjusts the final principal exactly',()=>{const out=previewSchedule(config,'1000.00',12,'2024-01-31');expect(out.schedule[0]).toMatchObject({dueDate:'2024-02-29',principal:'83.33',interest:'10.00',installmentAmount:'93.33',remainingBalance:'916.67'});expect(out.schedule[11]).toMatchObject({principal:'83.37',remainingBalance:'0.00'});expect(out.totalInterest).toBe('120.00');expect(out.totalPayable).toBe('1120.00')});
 it('distinguishes reducing balance and settles rounded residual',()=>{const out=previewSchedule({...config,interestMethod:'REDUCING'},'1000.00',12,'2025-01-31');expect(out.schedule[0]).toMatchObject({dueDate:'2025-02-28',interest:'10.00',installmentAmount:'88.85',remainingBalance:'921.15'});expect(out.schedule.at(-1)?.remainingBalance).toBe('0.00');expect(out.totalInterest).not.toBe('120.00')});
 it('handles zero rate and half-up rounding without floats',()=>{const out=previewSchedule({...config,annualRate:'0'},'1000.00',3,'2025-01-31');expect(out.schedule.map(x=>x.principal)).toEqual(['333.33','333.33','333.34']);expect(out.totalInterest).toBe('0.00');expect(previewSchedule({...config,annualRate:'0.006'},'1000.00',1,'2025-01-31').totalInterest).toBe('0.01')});
 it('rejects invalid terms rather than silently rounding',()=>{expect(()=>previewSchedule(config,'1000.001',12,'2025-01-31')).toThrow();expect(()=>previewSchedule(config,'1000.00',0,'2025-01-31')).toThrow();expect(()=>previewSchedule(config,'1000.00',12,'2025-02-30')).toThrow();expect(productConfig.safeParse({...config,repaymentFrequency:'WEEKLY'}).success).toBe(false);expect(productConfig.safeParse({...config,annualRate:'100.001'}).success).toBe(false)});
});

describe('actual-day illustrative schedules',()=>{
 const daily=productConfig.parse({...config,scheduleMode:'ACTUAL_DAYS_V1',interestMethod:'DAILY_REDUCING',interestFrequency:'DAILY',repaymentFrequency:'MONTHLY',dayCount:'ACT_365',compounding:'NONE',holidayAdjustment:'NONE',holidayDates:[]});
 it('accrues actual days on the opening reducing balance, settling principal exactly',()=>{
  const out=previewSchedule(daily,'1000.00',2,'2024-01-31');
  expect(out.schedule).toEqual([{installment:1,dueDate:'2024-02-29',principal:'500.00',interest:'9.53',installmentAmount:'509.53',remainingBalance:'500.00'},{installment:2,dueDate:'2024-03-31',principal:'500.00',interest:'5.10',installmentAmount:'505.10',remainingBalance:'0.00'}]);
  expect(out.totalInterest).toBe('14.63');expect(out.totalPayable).toBe('1014.63');
 });
 it('supports grace, explicit holidays, and monthly nominal rate annualization',()=>{
  const c=productConfig.parse({...daily,interestMethod:'FLAT',annualRate:'1',rateConvention:'MONTHLY',dayCount:'ACT_360',holidayAdjustment:'NEXT',holidayDates:['2024-02-29'],gracePeriods:1});
  const out=previewSchedule(c,'1000.00',2,'2024-01-31');
  expect(out.schedule[0]).toMatchObject({dueDate:'2024-03-01',principal:'0.00',interest:'10.00'});
  expect(out.schedule[1]).toMatchObject({dueDate:'2024-03-31',principal:'1000.00',interest:'10.00',remainingBalance:'0.00'});
 });
 it('supports daily, weekly, fortnightly, monthly and quarterly anchored dates',()=>{
  for(const [frequency,date] of [['DAILY','2025-02-01'],['WEEKLY','2025-02-07'],['FORTNIGHTLY','2025-02-14'],['MONTHLY','2025-02-28'],['QUARTERLY','2025-04-30']] as const){
   const c=productConfig.parse({...daily,repaymentFrequency:frequency,annualRate:'0'});
   const out=previewSchedule(c,'1000.00',3,'2025-01-31');expect(out.schedule[0].dueDate).toBe(date);expect(out.schedule.at(-1)?.remainingBalance).toBe('0.00');expect(out.totalPayable).toBe('1000.00');
  }
 });
 it('rejects overlapping adjusted dates, excessive grace and unimplemented fees',()=>{
  expect(()=>previewSchedule({...daily,gracePeriods:2},'1000.00',2,'2025-01-01')).toThrow(/Grace/);
  expect(()=>previewSchedule({...daily,repaymentFrequency:'DAILY',holidayAdjustment:'NEXT',holidayDates:['2025-01-02']},'1000.00',2,'2025-01-01')).toThrow(/strictly increasing/);
  expect(()=>previewSchedule({...daily,fees:[{name:'Fee',kind:'FIXED',value:'10',basis:'FIXED',conditions:'',settlement:'SEPARATE',taxPercent:'0'}]},'1000.00',2,'2025-01-01')).toThrow(/fees/);
 });
});

describe('actual day boundary and generated reconciliation checks',()=>{
 const c=productConfig.parse({...config,scheduleMode:'ACTUAL_DAYS_V1',interestMethod:'DAILY_REDUCING',interestFrequency:'DAILY',repaymentFrequency:'MONTHLY',dayCount:'ACT_365',compounding:'NONE',holidayAdjustment:'NONE',holidayDates:[]});
 it('matches hand-computed rational references for ACT/360, monthly rate and flat basis',()=>{
  const x=previewSchedule({...c,interestMethod:'FLAT',annualRate:'1',rateConvention:'MONTHLY',dayCount:'ACT_360'},'1000.00',2,'2024-01-31');
  // 1000 × .12 × 29/360 = 9.666..., then × 31/360 = 10.333...
  expect(x.schedule.map(z=>z.interest)).toEqual(['9.67','10.33']);expect(x.totalInterest).toBe('20.00');
 });
 it('handles consecutive previous and next holidays and rejects collisions',()=>{
  const x={...c,repaymentFrequency:'MONTHLY' as const,holidayDates:['2025-02-27','2025-02-28','2025-03-01']};
  expect(previewSchedule({...x,holidayAdjustment:'PREVIOUS'},'1000.00',2,'2025-01-31').schedule[0].dueDate).toBe('2025-02-26');
  expect(previewSchedule({...x,holidayAdjustment:'NEXT'},'1000.00',2,'2025-01-31').schedule[0].dueDate).toBe('2025-03-02');
  expect(()=>previewSchedule({...c,repaymentFrequency:'DAILY',holidayAdjustment:'PREVIOUS',holidayDates:['2025-01-02']},'1000.00',2,'2025-01-01')).toThrow(/strictly increasing/);
 });
 it('allows count minus one interest-only grace periods and rejects the boundary',()=>{
  const out=previewSchedule({...c,annualRate:'0',gracePeriods:2},'1000.00',3,'2025-01-01');
  expect(out.schedule.map(x=>x.principal)).toEqual(['0.00','0.00','1000.00']);expect(out.schedule.map(x=>x.interest)).toEqual(['0.00','0.00','0.00']);
  expect(()=>previewSchedule({...c,gracePeriods:3},'1000.00',3,'2025-01-01')).toThrow(/Grace/);
 });
 it('validates dates, rates, installment limits and explicit first date',()=>{
  expect(productConfig.safeParse({...c,annualRate:'100.0001'}).success).toBe(false);
  expect(productConfig.safeParse({...c,firstRepayment:'ON_DATE',firstRepaymentDate:'2025-02-30'}).success).toBe(false);
  const x=productConfig.parse({...c,firstRepayment:'ON_DATE',firstRepaymentDate:'2025-02-20'});
  expect(previewSchedule(x,'1000.00',2,'2025-01-01').schedule[0].dueDate).toBe('2025-02-20');
  expect(()=>previewSchedule(x,'1000.00',2,'2025-02-20')).toThrow();
  expect(()=>previewSchedule(c,'1000.00',0,'2025-01-01')).toThrow();
  expect(()=>previewSchedule(c,'1000.00',37,'2025-01-01')).toThrow();
 });
 it('reconciles principal and maintains non-negative balances for generated valid combinations',()=>{
  const wide=productConfig.parse({...c,minAmount:'0.01',defaultAmount:'1.00',maxAmount:'999999999999.99'});
  for(const amount of ['0.01','1.00','1234.56','999999999999.99']) for(const n of [1,2,3,12,36]) for(const method of ['FLAT','DAILY_REDUCING'] as const){
   // Rounded equal-principal schedules that cannot produce positive principal are rejected, not forced.
   const total=BigInt(amount.replace('.',''));const rounded=(total*2n+BigInt(n))/(2n*BigInt(n));if(n>1&&(rounded===0n||rounded*BigInt(n-1)>=total)){expect(()=>previewSchedule({...wide,interestMethod:method},amount,n,'2024-01-31')).toThrow();continue}
   const out=previewSchedule({...wide,interestMethod:method},amount,n,'2024-01-31');
   const cents=(s:string)=>BigInt(s.replace('.',''));expect(out.schedule.reduce((sum,row)=>sum+cents(row.principal),0n)).toBe(cents(amount));
   expect(out.schedule.every(row=>cents(row.remainingBalance)>=0n)).toBe(true);expect(out.schedule.at(-1)?.remainingBalance).toBe('0.00');
  }
 });
});
