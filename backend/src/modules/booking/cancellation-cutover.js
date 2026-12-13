export async function inspectCancellationCutover(db) {
  const { rows: [counts] } = await db.raw(`
    SELECT
      count(*) FILTER (WHERE NOT payment_owned AND status IN ('preparing', 'refund_pending', 'refunded'))::int AS legacy_refunds,
      count(*) FILTER (WHERE NOT payment_owned AND (
        notification_status IN ('pending', 'processing', 'unknown')
        OR (status = 'completed' AND notification_status IS NULL)
      ))::int AS legacy_notifications,
      count(*) FILTER (WHERE payment_owned AND status IN ('preparing', 'refund_pending', 'refunded'))::int AS owned_refunds,
      count(*) FILTER (WHERE payment_owned AND notification_status IN ('pending', 'processing', 'unknown'))::int AS owned_notifications
    FROM booking_cancellation_intents
  `);
  return {
    legacyRefunds: counts.legacy_refunds,
    legacyNotifications: counts.legacy_notifications,
    ownedRefunds: counts.owned_refunds,
    ownedNotifications: counts.owned_notifications,
    ready: counts.legacy_refunds === 0 && counts.legacy_notifications === 0,
  };
}
