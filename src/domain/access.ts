import type { Actor, Capability } from './model';
export class DomainError extends Error {
  /** Field-level detail for the client; set by subclasses such as IssuesError. */
  issues?: readonly unknown[];
  constructor(
    message: string,
    public code = 'VALIDATION',
    public status = 400,
    /** The form field the problem is about, so the screen can show it under that field. */
    public field?: string,
  ) {
    super(message);
  }
}
export function assertCapability(actor: Actor, capability: Capability) {
  if (!actor.capabilities.includes(capability))
    throw new DomainError('You do not have permission for this action.', 'FORBIDDEN', 403);
}
export function assertCompany(actor: Actor, companyId: string, capability?: Capability) {
  if (!actor.companyIds.includes(companyId))
    throw new DomainError('Company access is unavailable.', 'NOT_FOUND', 404);
  if (capability) assertCapability(actor, capability);
}
export function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
