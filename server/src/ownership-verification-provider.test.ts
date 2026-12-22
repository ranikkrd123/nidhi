import {describe,it,expect} from 'vitest';
import {ownershipVerificationProvider,VerificationUnavailableError} from './ownership-verification-provider.js';
describe('unconfigured independent ownership verification',()=>{
 const subject={companyId:1,branchId:1,customerId:1,portalUserId:1,linkRequestId:1};
 it('fails closed at initiation without a configured provider',async()=>{expect(ownershipVerificationProvider.availability).toBe('UNAVAILABLE');await expect(ownershipVerificationProvider.start(subject)).rejects.toBeInstanceOf(VerificationUnavailableError)});
 it('never resolves an arbitrary reference as a successful verification',async()=>{await expect(ownershipVerificationProvider.resolve('fictional-reference',subject)).rejects.toBeInstanceOf(VerificationUnavailableError)});
});
