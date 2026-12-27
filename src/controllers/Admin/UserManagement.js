const pool = require("../../db");
const bcrypt = require("bcrypt");
const logAdminAction = require("../../utils/adminLogger");


// Get all users 
const getAllUsers = async (page = 1, limit = 10, filters = {}) => {
  const { search, role } = filters;
  const offset = (page - 1) * limit;

  let query = `
    SELECT 
      user_id, name, email, role, is_blocked, is_active, contact_number, address, org_type, org_description, bio, created_at,
      (SELECT COUNT(*)::int FROM complaint_flag cf WHERE cf.flagger_user_id = users.user_id) AS moderation_reports_made
      ,(SELECT COUNT(*)::int FROM complaint_flag cf WHERE cf.flagger_user_id = users.user_id AND COALESCE(cf.status, 'pending') = 'pending') AS moderation_reports_pending
      FROM users
      WHERE 1=1
  `;
  const values = [];
  let paramIndex = 1;

  if (search && typeof search === "string" && search.trim().length > 0) {
    query += ` AND (name ILIKE $${paramIndex} OR email ILIKE $${paramIndex})`;
    values.push(`%${search.trim()}%`);
    paramIndex++;
  }

  if (role && typeof role === "string" && role.trim().length > 0) {
    query += ` AND role = $${paramIndex}`;
    values.push(role.trim().toLowerCase());
    paramIndex++;
  }

  const countQuery = `SELECT COUNT(*) FROM (${query}) AS filtered_users`;
  const countValues = [...values];

  query += ` ORDER BY created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
  values.push(limit, offset);

  const usersRes = await pool.query(query, values);
  const totalRes = await pool.query(countQuery, countValues);
  
  const total = parseInt(totalRes.rows[0].count);

  return {
    users: usersRes.rows,
    total
  };
};

// Get user by ID
const getUserById = async (user_id) => {
  const res = await pool.query(
    `SELECT 
      user_id, name, email, role, is_blocked, is_active, contact_number, address, org_type, org_description, bio,
      organization_verification_status, verification_document_url, verification_review_note,
      (SELECT COUNT(*)::int FROM complaint c WHERE c.user_id = users.user_id) AS complaints_submitted,
      (SELECT COUNT(*)::int FROM complaint_report cr WHERE cr.organization_id = users.user_id) AS reports_received,
      (SELECT COUNT(*)::int FROM complaint_flag cf WHERE cf.flagger_user_id = users.user_id) AS moderation_reports_made,
      COALESCE((SELECT json_agg(activity ORDER BY activity.submitted_at DESC)
        FROM (SELECT c.complaint_id, c.title, c.status, c.submission_date AS submitted_at
              FROM complaint c WHERE c.user_id = users.user_id
              ORDER BY c.submission_date DESC LIMIT 5) activity), '[]'::json) AS recent_complaints,
      COALESCE((SELECT json_agg(activity ORDER BY activity.reported_at DESC)
        FROM (SELECT cr.complaint_id, c.title, cr.status, cr.created_at AS reported_at
              FROM complaint_report cr JOIN complaint c ON c.complaint_id = cr.complaint_id
              WHERE cr.organization_id = users.user_id
              ORDER BY cr.created_at DESC LIMIT 5) activity), '[]'::json) AS recent_reports,
      COALESCE((SELECT json_agg(activity ORDER BY activity.flagged_at DESC)
        FROM (SELECT cf.flag_id, cf.complaint_id, cf.reason, cf.status, cf.created_at AS flagged_at, c.title
              FROM complaint_flag cf JOIN complaint c ON c.complaint_id = cf.complaint_id
              WHERE cf.flagger_user_id = users.user_id
              ORDER BY cf.created_at DESC LIMIT 5) activity), '[]'::json) AS recent_moderation_reports,
      CASE WHEN avatar IS NOT NULL THEN encode(avatar, 'base64') ELSE NULL END AS avatar, created_at
      FROM users
      WHERE user_id = $1`,
    [user_id]
  );
  return res.rows[0];
};

// Create New user
const createUser = async (name, email, password, role = "user", adminId) => {
  const hash = await bcrypt.hash(password, 10);
  const res = await pool.query(
    `INSERT INTO users (name,email,password,role)
     VALUES ($1,$2,$3,$4)
     RETURNING user_id, name, email, role, created_at`,
    [name, email, hash, role]
  );
  
  if (res.rows[0] && adminId) {
    await logAdminAction(adminId, 'CREATE_USER', `Created new user: ${email} with role: ${role}`);
  }

  return res.rows[0];
};


// Update user Profile
const updateUser = async (user_id, data, adminId) => {
  const { name, contact_number, address, bio, avatar, org_type, org_description } = data;

  const res = await pool.query(
    `UPDATE users
     SET name=$1,
         contact_number=$2,
         address=$3,
         bio=$4,
         avatar=$5,
         org_type=$6,
         org_description=$7
     WHERE user_id=$8
     RETURNING user_id, name, email, role, contact_number, address, bio, 
               CASE WHEN avatar IS NOT NULL THEN encode(avatar, 'base64') ELSE NULL END AS avatar, 
               org_type, org_description`,
    [name, contact_number, address, bio, avatar, org_type, org_description, user_id]
  );

  if (res.rows[0] && adminId) {
      await logAdminAction(adminId, 'UPDATE_USER', `Updated user profile for: ${res.rows[0].email} (#${user_id})`);
  }

  return res.rows[0];
};


// Change Role
const switchRole = async (user_id, role, adminId) => {
  const res = await pool.query(
    `UPDATE users
     SET role = $1,
         organization_verification_status = CASE
           WHEN $1 = 'organization' THEN 'pending_verification'
           ELSE organization_verification_status
         END,
         verification_reviewed_by = CASE WHEN $1 = 'organization' THEN NULL ELSE verification_reviewed_by END,
         verification_reviewed_at = CASE WHEN $1 = 'organization' THEN NULL ELSE verification_reviewed_at END,
         verification_review_note = CASE WHEN $1 = 'organization' THEN NULL ELSE verification_review_note END
     WHERE user_id=$2
     RETURNING user_id, name, email, role, organization_verification_status`,
    [role, user_id]
  );
  
  if (res.rows[0] && adminId) {
    await logAdminAction(adminId, 'CHANGE_ROLE', `Changed role for user ${res.rows[0].email} to: ${role}`);
  }

  return res.rows[0];
};


// Block or unblock user
const setUserBlockStatus = async (user_id, isBlocked, adminId) => {
  const res = await pool.query(
    `UPDATE users
     SET is_blocked = $1,
         is_active = CASE WHEN $1 = true THEN false ELSE is_active END
     WHERE user_id = $2
     RETURNING user_id, name, email, role, is_blocked, is_active`,
    [isBlocked, user_id]
  );

  if (res.rows[0] && adminId) {
    await logAdminAction(
      adminId,
      isBlocked ? 'BLOCK_USER' : 'UNBLOCK_USER',
      `${isBlocked ? 'Blocked' : 'Unblocked'} user: ${res.rows[0].email} (#${user_id})`
    );
  }

  return res.rows[0];
};


// Change password
const changePassword = async (user_id, newPassword, adminId) => {
  const hash = await bcrypt.hash(newPassword, 10);
  const res = await pool.query(`UPDATE users SET password=$1 WHERE user_id=$2 RETURNING email`, [hash, user_id]);
  
  if (res.rows[0] && adminId) {
    await logAdminAction(adminId, 'CHANGE_PASSWORD', `Changed password for user: ${res.rows[0].email} (#${user_id})`);
  }
};


module.exports = {
  getAllUsers,
  getUserById,
  createUser,
  updateUser,
  switchRole,
  changePassword,
  setUserBlockStatus,
};
