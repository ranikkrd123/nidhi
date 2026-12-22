import {Decimal} from 'decimal.js';
import {ProductConfig} from './loan-product-schema.js';
Decimal.set({precision:40,rounding:Decimal.ROUND_HALF_UP});
function dueDate(start:string,months:number){const [year,month,day]=start.split('-').map(Number);const base=new Date(Date.UTC(year,month-1+months,1));const last=new Date(Date.UTC(base.getUTCFullYear(),base.getUTCMonth()+1,0)).getUTCDate();base.setUTCDate(Math.min(day,last));return base.toISOString().slice(0,10)}
export function previewSchedule(c:ProductConfig,amount:string,months:number,start:string){const principal=new Decimal(amount);if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||Number.isNaN(Date.parse(start))||new Date(start).toISOString().slice(0,10)!==start||!/^\d{4}-\d{2}-\d{2}$/.test(start)||start<'1900-01-01'||start>'2100-12-31')throw Error('Invalid start date.');if(!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(amount)||principal.lt(c.minAmount)||principal.gt(c.maxAmount)||!Number.isInteger(months)||months<c.minTenure||months>c.maxTenure)throw Error('Amount or tenure is outside configured limits.');if(c.scheduleMode==='ACTUAL_DAYS_V1')return actualDaysSchedule(c,principal,months,start);const round=(x:Decimal)=>x.toDecimalPlaces(2,Decimal.ROUND_HALF_UP);const rate=new Decimal(c.annualRate).div(1200);const fixedPrincipal=round(principal.div(months));const flatInterest=round(principal.mul(rate));const payment=rate.isZero()?round(principal.div(months)):round(principal.mul(rate).div(new Decimal(1).minus(new Decimal(1).plus(rate).pow(-months))));let balance=principal,totalInterest=new Decimal(0);const schedule=[];for(let i=1;i<=months;i++){const interest=c.interestMethod==='FLAT'?flatInterest:round(balance.mul(rate));let part=c.interestMethod==='FLAT'?fixedPrincipal:payment.minus(interest);if(i===months)part=balance;if(part.lte(0)||part.gt(balance))throw Error('This configuration cannot produce a valid rounded schedule.');balance=round(balance.minus(part));totalInterest=totalInterest.plus(interest);schedule.push({installment:i,dueDate:dueDate(start,i),principal:part.toFixed(2),interest:interest.toFixed(2),installmentAmount:part.plus(interest).toFixed(2),remainingBalance:balance.toFixed(2)})}return {schedule,totalPrincipal:principal.toFixed(2),totalInterest:totalInterest.toFixed(2),totalPayable:principal.plus(totalInterest).toFixed(2),assumptions:'Illustrative only: monthly periods; annual nominal rate divided by 12; half-up rounding per installment; last principal adjusted to settle balance. No grace, compounding, holidays, fees, taxes or penalties included. Not an offer, accounting entry or payment.'}}

// V1 intentionally uses equal principal, not an implicit EMI convention.
function actualDaysSchedule(c:ProductConfig,principal:Decimal,count:number,start:string){
 if(c.interestFrequency!=='DAILY'||!c.dayCount||c.compounding!=='NONE'||!c.holidayAdjustment||!c.holidayDates||!['FLAT','DAILY_REDUCING'].includes(c.interestMethod))throw Error('Unsupported actual-day configuration.');
 if(c.fees.length)throw Error('Actual-day preview with fees is not yet supported.');
 if(c.gracePeriods>=count)throw Error('Grace periods must be fewer than installments.');
 if(c.firstRepayment==='AFTER_DAYS'&&!c.firstRepaymentDays)throw Error('First repayment days required.');
 const day=86400000; const round=(x:Decimal)=>x.toDecimalPlaces(2,Decimal.ROUND_HALF_UP);
 const addDays=(date:string,n:number)=>new Date(Date.parse(date+'T00:00:00Z')+n*day).toISOString().slice(0,10);
 const interval=(date:string,n:number)=>{switch(c.repaymentFrequency){case 'DAILY':return addDays(date,n);case 'WEEKLY':return addDays(date,7*n);case 'FORTNIGHTLY':return addDays(date,14*n);case 'MONTHLY':return dueDate(date,n);case 'QUARTERLY':return dueDate(date,3*n);default:throw Error('Unsupported repayment frequency.')}};
 const first=c.firstRepayment==='ON_DATE'?c.firstRepaymentDate!:c.firstRepayment==='AFTER_DAYS'?addDays(start,c.firstRepaymentDays!):interval(start,1);
 if(!first||first<=start)throw Error('First repayment date must be after start date.');
 const holidays=new Set(c.holidayDates); let previous=start,balance=principal,totalInterest=new Decimal(0);const schedule=[];
 const fixed=round(principal.div(count-c.gracePeriods));
 const annual=new Decimal(c.annualRate).mul(c.rateConvention==='MONTHLY'?12:1).div(100);
 for(let i=0;i<count;i++){
  const scheduled=c.firstRepayment==='ONE_PERIOD'?interval(start,i+1):interval(first,i);
  let due=scheduled;let shifts=0;
  while(c.holidayAdjustment!=='NONE'&&holidays.has(due)){due=addDays(due,c.holidayAdjustment==='NEXT'?1:-1);if(++shifts>300)throw Error('Cannot adjust holiday date.');}
  if(due<=previous||due>'2100-12-31')throw Error('Adjusted repayment dates must be strictly increasing and within supported date range.');
  const days=(Date.parse(due+'T00:00:00Z')-Date.parse(previous+'T00:00:00Z'))/day;
  const interest=round((c.interestMethod==='FLAT'?principal:balance).mul(annual).mul(days).div(c.dayCount==='ACT_360'?360:365));
  const part=i<c.gracePeriods?new Decimal(0):i===count-1?balance:fixed;
  if(part.gt(balance)||(i>=c.gracePeriods&&part.lte(0)))throw Error('This configuration cannot produce a valid rounded schedule.');
  balance=round(balance.minus(part));totalInterest=totalInterest.plus(interest);
  schedule.push({installment:i+1,dueDate:due,principal:part.toFixed(2),interest:interest.toFixed(2),installmentAmount:part.plus(interest).toFixed(2),remainingBalance:balance.toFixed(2)});previous=due;
 }
 return {schedule,totalPrincipal:principal.toFixed(2),totalInterest:totalInterest.toFixed(2),totalPayable:principal.plus(totalInterest).toFixed(2),assumptions:'Illustrative only: equal principal after interest-only grace; simple actual-day interest, monthly rate annualized by multiplying by 12, explicit holiday dates only (weekends not automatic), interest accrues to adjusted due dates; half-up per installment and final principal adjustment. Fees, taxes and penalties excluded. Not an offer, accounting entry or payment.'};
}
