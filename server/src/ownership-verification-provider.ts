/**
 * Server-controlled integration boundary; not an identity verifier.
 * Provider implementations must independently verify the exact customer and
 * authenticated portal subject, authenticate provider responses, enforce expiry
 * and single use, and avoid returning raw identity evidence. No implementation
 * can be selected from an HTTP request. No success consumer is wired today.
 */
export type OwnershipVerificationState='PENDING'|'VERIFIED'|'FAILED'|'REVOKED'|'EXPIRED';
export type VerificationSubject={companyId:number;branchId:number;customerId:number;portalUserId:number;linkRequestId:number};
export type VerificationEvidence={providerReference:string;verifiedAt:string;evidenceMetadata:Readonly<Record<string,string>>};
export interface OwnershipVerificationProvider {
 readonly availability:'AVAILABLE'|'UNAVAILABLE';
 /** Initiation must not accept identity claims as evidence of ownership. */
 start(subject:VerificationSubject):Promise<{providerReference:string;expiresAt:string}>;
 /** Must authenticate provider results and bind them to the exact subject. */
 resolve(providerReference:string,subject:VerificationSubject):Promise<{state:OwnershipVerificationState;evidence?:VerificationEvidence}>;
}
export class VerificationUnavailableError extends Error {constructor(){super('Independent verification provider unavailable');this.name='VerificationUnavailableError'}}
class UnavailableOwnershipVerificationProvider implements OwnershipVerificationProvider {
 readonly availability='UNAVAILABLE' as const;
 async start(_subject:VerificationSubject):Promise<never>{throw new VerificationUnavailableError()}
 async resolve(_providerReference:string,_subject:VerificationSubject):Promise<never>{throw new VerificationUnavailableError()}
}
// No environment switch or user input can activate an unintegrated provider.
export const ownershipVerificationProvider:OwnershipVerificationProvider=new UnavailableOwnershipVerificationProvider();
