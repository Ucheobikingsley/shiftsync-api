/** Preference keys: each maps to enable/disable + delivery applies to all enabled types. */
export const NOTIFICATION_PREFERENCE_TYPES = [
  'shift_assigned',
  'shift_updated',
  'schedule_published',
  'staff_coverage',
  'manager_coverage',
  'compliance_alerts',
  'staff_availability',
] as const;

export type NotificationPreferenceType =
  (typeof NOTIFICATION_PREFERENCE_TYPES)[number];

export const NOTIFICATION_TYPE_LABELS: Record<
  NotificationPreferenceType,
  string
> = {
  shift_assigned: 'New shifts assigned to you',
  shift_updated: 'Changes to shifts you are on (time, location, role)',
  schedule_published: 'When your schedule week is published',
  staff_coverage: 'Swap & pool updates (requests, approvals, outcomes)',
  manager_coverage: 'Coverage items needing your approval',
  compliance_alerts: 'Overtime / compliance warnings when assigning',
  staff_availability: 'When staff update availability at your locations',
};

export type NotificationDeliveryChannel = 'in_app' | 'in_app_email';

/** Legacy `kind` strings → preference bucket for rows missing `category`. */
const KIND_TO_PREFERENCE: Record<string, NotificationPreferenceType> = {
  'coverage.swap.request': 'staff_coverage',
  'coverage.swap.accepted': 'staff_coverage',
  'coverage.swap.declined': 'staff_coverage',
  'coverage.drop.open': 'manager_coverage',
  'coverage.drop.claimed': 'staff_coverage',
  'coverage.approved': 'staff_coverage',
  'coverage.rejected': 'staff_coverage',
  'coverage.cancelled': 'staff_coverage',
  'coverage.expired': 'staff_coverage',
  'coverage.shift.modified': 'staff_coverage',
  'shift.assigned': 'shift_assigned',
  'shift.updated': 'shift_updated',
  'schedule.week_published': 'schedule_published',
  'schedule.shift_published': 'schedule_published',
  'compliance.assign_warning': 'compliance_alerts',
  'staff.availability_changed': 'staff_availability',
};

export function preferenceTypeForKind(kind: string): NotificationPreferenceType {
  return KIND_TO_PREFERENCE[kind] ?? 'staff_coverage';
}
