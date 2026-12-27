const pool = require('../db');

const processNotificationOutbox = async (batchSize = 50) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const claimed = await client.query(
      `WITH next_events AS (
         SELECT event_id FROM notification_outbox
         WHERE processed_at IS NULL AND failed_at IS NULL AND attempts < 5
         ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT $1
       )
       UPDATE notification_outbox o
       SET attempts = o.attempts + 1
       FROM next_events n
       WHERE o.event_id = n.event_id
       RETURNING o.*`,
      [batchSize]
    );
    await client.query('COMMIT');

    let processed = 0;
    for (const event of claimed.rows) {
      try {
        const payload = event.payload || {};
        const message = event.event_type === 'SLA_ESCALATED'
          ? (payload.message || `Complaint #${event.aggregate_id} has exceeded its SLA`)
          : event.event_type === 'COMPLAINT_ASSIGNED'
          ? `Complaint #${event.aggregate_id} has been assigned to you`
          : `Complaint #${event.aggregate_id} status changed to ${payload.toStatus || 'updated'}`;

        await pool.query(
          `INSERT INTO notification (user_id, complaint_id, type, message, outbox_event_id)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (outbox_event_id) WHERE outbox_event_id IS NOT NULL DO NOTHING`,
          [event.recipient_user_id, event.aggregate_id, event.event_type.toLowerCase(), message, event.event_id]
        );
        await pool.query(
          `UPDATE notification_outbox SET processed_at = NOW() WHERE event_id = $1`,
          [event.event_id]
        );
        processed += 1;
      } catch (error) {
        await pool.query(
          `UPDATE notification_outbox
           SET failed_at = CASE WHEN attempts >= 5 THEN NOW() ELSE NULL END,
               last_error = $2
           WHERE event_id = $1`,
          [event.event_id, error.message]
        );
      }
    }
    return { claimed: claimed.rowCount, processed };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

module.exports = { processNotificationOutbox };
