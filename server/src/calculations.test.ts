import {describe,it,expect} from 'vitest'; import {indicativeEmi} from './calculations.js';
describe('indicative EMI',()=>{it('handles zero interest',()=>expect(indicativeEmi(12000,0,12)).toBe(1000));it('calculates reducing balance',()=>expect(indicativeEmi(100000,12,12)).toBeCloseTo(8884.88,2));it('rejects invalid terms',()=>expect(()=>indicativeEmi(100,12,0)).toThrow());});

import {indicativeFd, indicativeRd} from './calculations.js';
describe('indicative deposits',()=>{
 it('returns FD principal at zero interest',()=>expect(indicativeFd(100000,0,12)).toBe(100000));
 it('compounds FD monthly',()=>expect(indicativeFd(100000,12,12)).toBeCloseTo(112682.50,2));
 it('returns RD contributions at zero interest',()=>expect(indicativeRd(1000,0,12)).toBe(12000));
 it('compounds end-of-month RD contributions',()=>expect(indicativeRd(1000,12,12)).toBeCloseTo(12682.50,2));
 it('does not accrue on a single end-of-month deposit',()=>expect(indicativeRd(1000,12,1)).toBeCloseTo(1000,8));
 it('rejects invalid deposit inputs',()=>{expect(()=>indicativeFd(-1,5,12)).toThrow();expect(()=>indicativeRd(1000,5,0)).toThrow();expect(()=>indicativeRd(1000,101,12)).toThrow();});
});
