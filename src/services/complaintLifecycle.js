const pool = require('../db');

const TRANSITIONS = Object.freeze({
  Submitted: new Set(['Under Review']),
  Posted: new Set(['Under Review', 'Pending', 'Resolved']), // legacy compatibility
  Pending: new Set(['Under Review', 'Assigned', 'Resolved', 'Declined']), // legacy compatibility
  'Under Review': new Set(['Assigned', 'Declined']),
  Assigned: new Set(['In Progress', 'Declined']),
  'In Progress': new Set(['Resolved', 'Declined']),
  Resolved: new Set(['Reopened']),
  Reopened: new Set(['Under Review']),
  Declined: new Set(['Reopened']),
});

class InvalidComplaintTransitionError extends Error {
  constructor(fromStatus, toStatus) {
    super(`Invalid complaint transition: ${fromStatus} -> ${toStatus}`);
    this.name = 'InvalidComplaintTransitionError';
    this.code = 'INVALID_COMPLAINT_TRANSITION';
  }
}

const transitionComplaint = async ({ complaintId, toStatus, actorId, reason = null, fields = {} }) => {
  if (!Number.isInteger(Number(complaintId)) || !Number.isInteger(Number(actorId))) {
    throw new Error('Complaint ID and actor ID must be valid integers');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const current = await client.query(
      'SELECT complaint_id, status, user_id FROM complaint WHERE complaint_id = $1 FOR UPDATE',
      [complaintId]
    );
    if (current.rowCount === 0) {
      const error = new Error('Complaint not found');
      error.code = 'COMPLAINT_NOT_FOUND';
      throw error;
    }

    const fromStatus = current.rows[0].status;
    if (!TRANSITIONS[fromStatus]?.has(toStatus)) {
      throw new InvalidComplaintTransitionError(fromStatus, toStatus);
    }

    const updated = await client.query(
      `UPDATE complaint
       SET status = $1::complaint_status_enum,
           resolution_date = CASE WHEN $1 = 'Resolved' THEN NOW() ELSE resolution_date END
       WHERE complaint_id = $2
       RETURNING *`,
      [toStatus, complaintId]
    );

    const allowedFields = ['title', 'description', 'category', 'priority', 'latitude', 'longitude', 'address', 'img_proof'];
    const updates = allowedFields.filter((field) => fields[field] !== undefined && fields[field] !== null);
    let finalComplaint = updated.rows[0];
    if (updates.length > 0) {
      const assignments = updates.map((field, index) => `${field} = $${index + 1}`).join(', ');
      const values = updates.map((field) => fields[field]);
      values.push(complaintId);
      const result = await client.query(
        `UPDATE complaint SET ${assignments} WHERE complaint_id = $${values.length} RETURNING *`,
        values
      );
      finalComplaint = result.rows[0];
    }

    await client.query(
      `INSERT INTO complaint_status_history
       (complaint_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2::complaint_status_enum, $3::complaint_status_enum, $4, $5)`,
      [complaintId, fromStatus, toStatus, actorId, reason]
    );

    await client.query(
      `INSERT INTO notification_outbox
       (event_type, aggregate_type, aggregate_id, recipient_user_id, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        'COMPLAINT_STATUS_CHANGED',
        'complaint',
        complaintId,
        current.rows[0].user_id,
        JSON.stringify({ fromStatus, toStatus, reason }),
      ]
    );

    await client.query('COMMIT');
    return finalComplaint;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const getComplaintStatusHistory = async (complaintId) => {
  const result = await pool.query(
    `SELECT h.history_id, h.complaint_id, h.from_status, h.to_status,
            h.changed_by, u.name AS changed_by_name, h.reason, h.created_at
     FROM complaint_status_history h
     JOIN users u ON u.user_id = h.changed_by
     WHERE h.complaint_id = $1
     ORDER BY h.created_at ASC, h.history_id ASC`,
    [complaintId]
  );
  return result.rows;
};

module.exports = { TRANSITIONS, InvalidComplaintTransitionError, transitionComplaint, getComplaintStatusHistory };
