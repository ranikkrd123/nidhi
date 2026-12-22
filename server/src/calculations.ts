/** Indicative equal-period reducing-balance EMI. Not a posted accounting calculation. */
export function indicativeEmi(principal:number, annualPercent:number, months:number):number {
 if(!Number.isFinite(principal)||!Number.isFinite(annualPercent)||!Number.isInteger(months)||principal<=0||annualPercent<0||months<1||months>1200) throw new Error('Invalid inputs');
 const r=annualPercent/1200; return r===0?principal/months:principal*r/(1-Math.pow(1+r,-months));
}

/** Illustrative monthly compounding, not a deposit contract or posted calculation. */
export function indicativeFd(principal:number, annualPercent:number, months:number):number {
 validateDeposit(principal,annualPercent,months);
 return principal*Math.pow(1+annualPercent/1200,months);
}
/** Illustrative end-of-month contributions, monthly compounding. */
export function indicativeRd(installment:number, annualPercent:number, months:number):number {
 validateDeposit(installment,annualPercent,months);
 const rate=annualPercent/1200;
 return rate===0?installment*months:installment*Math.expm1(months*Math.log1p(rate))/rate;
}
function validateDeposit(amount:number, annualPercent:number, months:number):void {
 if(!Number.isFinite(amount)||amount<=0||amount>1e9||!Number.isFinite(annualPercent)||annualPercent<0||annualPercent>100||!Number.isInteger(months)||months<1||months>600) throw new Error('Invalid inputs');
}
