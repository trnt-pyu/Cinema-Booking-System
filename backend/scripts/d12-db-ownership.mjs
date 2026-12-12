// Reviewable, explicit ownership for the migrated baseline. Never grant ALL TABLES to runtime.
export const coreTables = Object.freeze([
  'users','cinemas','rooms','seats','movies','showtimes','prices','showtime_seats',
  'bookings','booking_seats','products','booking_items','tickets','ticket_checkins',
  'email_verification_tokens','password_reset_tokens','refresh_sessions','staff_assignments',
  'ticket_lookup_challenges','ticket_lookup_rate_limits','booking_cancellation_intents','password_reset_tokens',
  'internal_event_receipts',
]);
export const paymentTables = Object.freeze(['payments','payment_refunds','payment_confirmation_outbox','payment_cancellation_reservations','payment_internal_event_receipts']);
export const migrationTables = Object.freeze(['knex_migrations','knex_migrations_lock']);
export const corePaymentRead = Object.freeze({
  payments:Object.freeze(['id','booking_id','status','created_at']),
  payment_confirmation_outbox:Object.freeze(['payment_id','status']),
});
