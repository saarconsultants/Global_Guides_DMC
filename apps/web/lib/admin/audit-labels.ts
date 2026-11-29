// Plain-English names for AdminAuditLog actions. Unknown actions show as written.
const LABELS: Record<string, string> = {
  'wallet.credit': 'Wallet credit',
  'wallet.refund': 'Wallet refund',
  'wallet.debit': 'Wallet debit (correction)',
  'wallet.creditLimit': 'Credit limit changed',
  'agency.create': 'Agency created',
  'agency.invite': 'Owner invite sent',
  'agency.active': 'Agency set to active',
  'agency.pending': 'Agency set to pending',
  'agency.suspended': 'Agency suspended',
  'agency.markup': 'Default markup changed',
  'agency.details': 'Agency details changed',
  'agency.viewAs': 'Started look-only view',
  'agency.viewAsExit': 'Ended look-only view',
  'commission.ruleCreate': 'Commission rule added',
  'commission.ruleUpdate': 'Commission rule changed',
  'commission.ruleDelete': 'Commission rule deleted',
  'inbox.status': 'Group request status changed',
  'template.create': 'Template added',
  'template.update': 'Template changed',
  'template.delete': 'Template deleted',
  'template.publish': 'Template published',
  'template.unpublish': 'Template unpublished',
  'booking.settle.booked': 'Booking item settled as booked',
  'booking.settle.not_booked': 'Booking item settled as not booked',
};

export function auditLabel(action: string): string {
  return LABELS[action] ?? action;
}

/** Filter chips on the audit page: action prefix -> label. */
export const AUDIT_GROUPS = [
  { key: 'wallet', label: 'Wallet' },
  { key: 'agency', label: 'Agencies' },
  { key: 'commission', label: 'Commission' },
  { key: 'inbox', label: 'Group requests' },
  { key: 'booking', label: 'Bookings' },
  { key: 'template', label: 'Templates' },
] as const;
