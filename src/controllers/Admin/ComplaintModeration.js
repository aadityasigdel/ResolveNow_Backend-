const pool = require("../../db");
const logAdminAction = require("../../utils/adminLogger");

const ALLOWED_DECISIONS = new Set([
  "dismiss",
  "confirm_hide",
  "confirm_remove",
  "warning_only",
]);

//get all complaint flag
const listComplaintFlags = async (page = 1, limit = 20, status = "open", flaggerUserId = null) => {
  const offset = (page - 1) * limit;

  const baseParams = [];
  let whereClause = "";

  if (status && status !== "all") {
    whereClause = "WHERE cf.status = $1";
    baseParams.push(status);
  }
  if (Number.isInteger(Number(flaggerUserId))) {
    whereClause += whereClause ? " AND" : "WHERE";
    whereClause += ` cf.flagger_user_id = $${baseParams.length + 1}`;
    baseParams.push(Number(flaggerUserId));
  }

  const listParams = [...baseParams, limit, offset];

  const listQuery = `
    SELECT
      cf.flag_id,
      cf.complaint_id,
      cf.flagger_user_id,
      cf.reason_code,
      cf.reason_text,
      cf.severity_score,
      cf.status,
      cf.created_at,
      c.title AS complaint_title,
      c.moderation_status,
      u.name AS flagged_by_name,
      owner.user_id AS owner_user_id,
      owner.name AS owner_name
    FROM complaint_flag cf
    INNER JOIN complaint c ON c.complaint_id = cf.complaint_id
    INNER JOIN users u ON u.user_id = cf.flagger_user_id
    INNER JOIN users owner ON owner.user_id = c.user_id
    ${whereClause}
    ORDER BY cf.created_at DESC
    LIMIT $${baseParams.length + 1} OFFSET $${baseParams.length + 2}
  `;

  const countQuery = `SELECT COUNT(*)::int AS total FROM complaint_flag cf ${whereClause}`;

  const [listRes, countRes] = await Promise.all([
    pool.query(listQuery, listParams),
    pool.query(countQuery, baseParams),
  ]);

  return {
    flags: listRes.rows,
    total: countRes.rows[0]?.total || 0,
  };
};

//get comlaint flag
const getComplaintFlagById = async (flagId) => {
  const res = await pool.query(
    `SELECT
      cf.*, 
      c.title AS complaint_title,
      c.description AS complaint_description,
      c.moderation_status,
      u.name AS flagged_by_name,
      owner.user_id AS owner_user_id,
      owner.name AS owner_name
     FROM complaint_flag cf
     INNER JOIN complaint c ON c.complaint_id = cf.complaint_id
     INNER JOIN users u ON u.user_id = cf.flagger_user_id
     INNER JOIN users owner ON owner.user_id = c.user_id
     WHERE cf.flag_id = $1`,
    [flagId]
  );

  return res.rows[0] || null;
};

//decline flag
const decideComplaintFlag = async (flagId, decision, resolutionNote, adminId) => {
  if (!ALLOWED_DECISIONS.has(decision)) {
    throw new Error("Invalid moderation decision");
  }
  const resolvedStatus = decision === "dismiss" ? "dismissed" : "confirmed";
  const moderationStatus =
    decision === "confirm_hide" ? "hidden"
      : decision === "confirm_remove" ? "removed"
        : decision === "warning_only" ? "under_review"
          : "normal";

  const client = await pool.connect();
  let flag;

  try {
    await client.query("BEGIN");

    const flagRes = await client.query(
      `SELECT cf.flag_id, cf.complaint_id, cf.status, c.user_id AS complaint_owner_id, c.title, c.moderation_status
       FROM complaint_flag cf
       INNER JOIN complaint c ON c.complaint_id = cf.complaint_id
       WHERE cf.flag_id = $1
       FOR UPDATE`,
      [flagId]
    );

    if (flagRes.rows.length === 0) {
      throw new Error("Flag not found");
    }

    flag = flagRes.rows[0];
    if (flag.status === "dismissed" || flag.status === "confirmed") {
      await client.query("COMMIT");
      return {
        flagId,
        complaintId: flag.complaint_id,
        decision,
        moderationStatus: flag.moderation_status,
        alreadyResolved: true,
      };
    }

    await client.query(
      `UPDATE complaint_flag
       SET status = $1,
           resolved_at = NOW(),
           resolved_by = $2,
           resolution_note = $3
       WHERE flag_id = $4`,
      [resolvedStatus, adminId, resolutionNote || null, flagId]
    );

    await client.query(
      `UPDATE complaint
       SET moderation_status = $1::complaint_moderation_status_enum
       WHERE complaint_id = $2`,
      [moderationStatus, flag.complaint_id]
    );

    if (decision === "warning_only") {
      const warningMessage = resolutionNote && resolutionNote.trim().length > 0
        ? `Moderation warning: ${resolutionNote.trim()}`
        : "Your complaint received a moderation warning. Please review community rules.";

      await client.query(
        `INSERT INTO notification (user_id, complaint_id, type, message)
         VALUES ($1, $2, 'complaint_warning', $3)`,
        [flag.complaint_owner_id, flag.complaint_id, warningMessage]
      );
    }

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  await logAdminAction(
    adminId,
    "MODERATE_COMPLAINT_FLAG",
    `Decision ${decision} on flag #${flagId} for complaint #${flag.complaint_id} (${flag.title || 'untitled'})`
  );

  return {
    flagId,
    complaintId: flag.complaint_id,
    decision,
    moderationStatus,
    alreadyResolved: false,
  };
};

module.exports = {
  listComplaintFlags,
  getComplaintFlagById,
  decideComplaintFlag,
};
