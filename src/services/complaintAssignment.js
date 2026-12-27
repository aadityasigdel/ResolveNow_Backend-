const pool = require('../db');

const assignComplaint = async ({ complaintId, assigneeId, assignedBy, reason = null }) => {
  const complaintNumber = Number(complaintId);
  const assigneeNumber = Number(assigneeId);
  const actorNumber = Number(assignedBy);

  if (![complaintNumber, assigneeNumber, actorNumber].every(Number.isInteger)) {
    const error = new Error('Complaint ID, assignee ID, and actor ID must be valid integers');
    error.code = 'INVALID_ASSIGNMENT_INPUT';
    throw error;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const complaint = await client.query(
      `SELECT complaint_id, status, current_assignee_id
       FROM complaint WHERE complaint_id = $1 FOR UPDATE`,
      [complaintNumber]
    );
    if (complaint.rowCount === 0) {
      const error = new Error('Complaint not found');
      error.code = 'COMPLAINT_NOT_FOUND';
      throw error;
    }

    const assignee = await client.query(
      `SELECT user_id, role, is_active, is_blocked
       FROM users WHERE user_id = $1`,
      [assigneeNumber]
    );
    if (assignee.rowCount === 0) {
      const error = new Error('Assignee not found');
      error.code = 'ASSIGNEE_NOT_FOUND';
      throw error;
    }
    const user = assignee.rows[0];
    if (!['organization', 'admin'].includes(user.role) || !user.is_active || user.is_blocked ||
        (user.role === 'organization' && user.organization_verification_status &&
          user.organization_verification_status !== 'verified')) {
      const error = new Error('Complaints can only be assigned to an active organization or administrator');
      error.code = 'INVALID_ASSIGNEE';
      throw error;
    }

    const fromStatus = complaint.rows[0].status;
    const targetStatus = ['Submitted', 'Posted', 'Under Review', 'Pending'].includes(fromStatus)
      ? 'Assigned'
      : fromStatus;

    await client.query(
      `UPDATE complaint_assignment
       SET active = FALSE, unassigned_at = NOW()
       WHERE complaint_id = $1 AND active = TRUE`,
      [complaintNumber]
    );
    const assignment = await client.query(
      `INSERT INTO complaint_assignment (complaint_id, assigned_to, assigned_by)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [complaintNumber, assigneeNumber, actorNumber]
    );

    await client.query(
      `UPDATE complaint SET current_assignee_id = $1, status = $2::complaint_status_enum
       WHERE complaint_id = $3`,
      [assigneeNumber, targetStatus, complaintNumber]
    );

    if (targetStatus !== fromStatus) {
      await client.query(
        `INSERT INTO complaint_status_history
         (complaint_id, from_status, to_status, changed_by, reason)
         VALUES ($1, $2::complaint_status_enum, $3::complaint_status_enum, $4, $5)`,
        [complaintNumber, fromStatus, targetStatus, actorNumber, reason || 'Complaint assigned']
      );
    }

    await client.query(
      `INSERT INTO notification_outbox
       (event_type, aggregate_type, aggregate_id, recipient_user_id, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        'COMPLAINT_ASSIGNED',
        'complaint',
        complaintNumber,
        assigneeNumber,
        JSON.stringify({ assignedBy: actorNumber, assignedTo: assigneeNumber }),
      ]
    );

    await client.query('COMMIT');
    return assignment.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

module.exports = { assignComplaint };
