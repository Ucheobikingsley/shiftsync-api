/** Stable action codes for filtering and exports. */
export const AuditActions = {
  SHIFT_CREATE: 'shift.create',
  SHIFT_UPDATE: 'shift.update',
  SHIFT_DELETE: 'shift.delete',
  SHIFT_ASSIGN: 'shift.assign',
  SHIFT_UNASSIGN: 'shift.unassign',
  SHIFT_PUBLISH_WEEK: 'schedule.publish_week',
  SHIFT_UNPUBLISH_WEEK: 'schedule.unpublish_week',
  COVERAGE_SWAP_REQUEST: 'coverage.swap_request',
  COVERAGE_SWAP_ACCEPT: 'coverage.swap_accept',
  COVERAGE_SWAP_DECLINE: 'coverage.swap_decline',
  COVERAGE_DROP_OFFER: 'coverage.drop_offer',
  COVERAGE_DROP_CLAIM: 'coverage.drop_claim',
  COVERAGE_APPROVE: 'coverage.approve',
  COVERAGE_REJECT: 'coverage.reject',
  COVERAGE_CANCEL: 'coverage.cancel_initiator',
} as const;

export type AuditAction = (typeof AuditActions)[keyof typeof AuditActions];

export const AuditEntityTypes = {
  SHIFT: 'shift',
  COVERAGE_REQUEST: 'coverage_request',
} as const;
