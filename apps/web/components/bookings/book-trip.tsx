// Server wrapper for the Book button: shown only to roles that may book (booking.create).
// Counsellors see a short note instead; the booking routes refuse them as well.
import { getActor } from '@/lib/auth/ctx';
import { can } from '@/lib/auth/permissions';
import { BookTripModal as Modal } from './book-trip-modal';

export async function BookTripModal(props: React.ComponentProps<typeof Modal>) {
  const actor = await getActor();
  if (!can(actor?.role, 'booking.create')) {
    return <span className="text-xs text-[rgb(var(--text-secondary))]">Ask your agency owner or ops to book.</span>;
  }
  return <Modal {...props} />;
}
