const pool = require('../db.js');
const bcrypt = require('bcrypt');

// Get all users
const getAllUsers = async () => {
    try {
        const result = await pool.query('SELECT user_id, name, email, role, contact_number, address, bio, created_at FROM users ORDER BY created_at DESC LIMIT 150');
        return result.rows;
    } catch (err) {
        console.error('Database query error:', err.stack);
        throw err;
    }
};

// Get single user
const getUserById = async (userId) => {
    try {
        const result = await pool.query(
            `SELECT 
        u.user_id,
        u.name,
        u.email,
        u.role,
        u.contact_number,
        u.address,
        u.org_type,
        u.org_description,
        (CASE WHEN u.avatar IS NOT NULL THEN encode(u.avatar, 'base64') ELSE NULL END) AS avatar,
        u.bio,
        u.created_at,
        (SELECT COUNT(*)::int FROM complaint c WHERE c.user_id = u.user_id) AS complaints_count,
        (SELECT COUNT(*)::int FROM vote v WHERE v.user_id = u.user_id) AS votes_count,
        (SELECT COUNT(*)::int FROM complaint c WHERE c.user_id = u.user_id AND c.status = 'Resolved') AS resolved_count
       FROM users u
       WHERE u.user_id = $1`,
            [userId]
        );
        return result.rows[0];
    } catch (err) {
        console.error('Database query error:', err.stack);
        throw err;
    }
};

// Create new user
const createUser = async (email, password, name, verificationToken, options = {}) => {
    const passwordHash = await bcrypt.hash(password, 10);
    const isOrganization = options.accountType === 'organization';
    const result = await pool.query(
        `INSERT INTO users (
            email, password, name, role, istrackerverified, email_verification_token,
            org_type, org_description, organization_verification_status
        )
        VALUES ($1, $2, $3, $4, FALSE, $5, $6, $7, $8)
        RETURNING user_id, email, name, role, organization_verification_status`,
        [
            email,
            passwordHash,
            name,
            isOrganization ? 'organization' : 'user',
            verificationToken,
            isOrganization ? options.orgType || null : null,
            isOrganization ? options.orgDescription || null : null,
            isOrganization ? 'pending_verification' : null,
        ]
    );
    return result.rows[0];
};


// Get all organizations
const getAllOrganizations = async () => {
    try {
        const result = await pool.query(
            "SELECT user_id, name, email FROM users WHERE role = 'organization' AND organization_verification_status = 'verified' AND is_active = TRUE AND is_blocked = FALSE ORDER BY name ASC"
        );
        return result.rows;
    } catch (err) {
        console.error('Database query error:', err.stack);
        throw err;
    }
};

module.exports = {
    getAllUsers,
    getUserById,
    createUser,
    getAllOrganizations,
};
