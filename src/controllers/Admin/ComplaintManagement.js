const pool = require("../../db");
const logAdminAction = require("../../utils/adminLogger");
const { extractImageUrl, createSignedImageUrl } = require("../../utils/cloudinary");
const { transitionComplaint } = require("../../services/complaintLifecycle");
const { getCachedJson, setCachedJson } = require("../../utils/redisClient");


// Get all complaints 
const getAllComplaints = async (page = 1, limit = 10, filters = {}) => {
    const { search, status, category, date } = filters;
    const cacheKey = `admin:complaints:${JSON.stringify({ page, limit, search, status, category, date })}`;
    const cached = await getCachedJson(cacheKey);
    if (cached) return cached;
    const offset = (page - 1) * limit;

    let query = `
        SELECT 
            complaint_id, user_id, title, description, category, 
            priority, status, submission_date, latitude, longitude, address,
            (img_proof IS NOT NULL) AS has_image
        FROM complaint
        WHERE COALESCE(moderation_status::text, 'normal') <> 'removed'
    `;
    const values = [];
    let paramIndex = 1;

    if (search && typeof search === "string" && search.trim().length > 0) {
        query += ` AND (title ILIKE $${paramIndex} OR description ILIKE $${paramIndex})`;
        values.push(`%${search.trim()}%`);
        paramIndex++;
    }

    
    if (status && typeof status === "string" && status.trim().length > 0) {
        query += ` AND status = $${paramIndex}`;
        values.push(status.trim());
        paramIndex++;
    }

    
    if (category && typeof category === "string" && category.trim().length > 0) {
        query += ` AND category = $${paramIndex}`;
        values.push(category.trim());
        paramIndex++;
    }

    if (date) {
        if (date === "today") {
            query += ` AND submission_date >= CURRENT_DATE`;
        } else if (date === "week") {
            query += ` AND submission_date >= CURRENT_DATE - INTERVAL '7 days'`;
        } else if (date === "month") {
            query += ` AND submission_date >= CURRENT_DATE - INTERVAL '30 days'`;
        }
    }

    const countQuery = `SELECT COUNT(*) FROM (${query}) AS filtered_complaints`;
    const countValues = [...values];

    query += ` ORDER BY submission_date DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    values.push(limit, offset);

    const complaintsResult = await pool.query(query, values);
    const totalResult = await pool.query(countQuery, countValues);

    const response = {
        complaints: complaintsResult.rows,
        total: parseInt(totalResult.rows[0].count, 10),
    };
    await setCachedJson(cacheKey, response, 20);
    return response;
};

// Get single complaint 
const getComplaintById = async (id) => {
    const query = `
        SELECT 
            c.*,
            c.img_proof_public_id,
            (CASE WHEN c.img_proof IS NOT NULL THEN encode(c.img_proof, 'base64') ELSE NULL END) AS img_proof_base64,
            u.name AS user_name,
            u.email AS user_email,
            u.contact_number,
            u.org_type,
            u.org_description
        FROM complaint c
        JOIN users u 
            ON c.user_id = u.user_id
        WHERE c.complaint_id = $1
    `;

    const { rows } = await pool.query(query, [id]);
    const row = rows[0] || null;
    if (row && row.img_proof) {
        const url = row.img_proof_public_id
            ? createSignedImageUrl(row.img_proof_public_id)
            : extractImageUrl(row.img_proof);
        if (url) {
            row.img_proof_base64 = url;
        }
    }
    delete row?.img_proof_public_id;

    return row;
};

// Update complaint
const updateComplaint = async (id, data, adminId) => {
    const {
        title,
        description,
        category,
        priority,
        status,
        latitude,
        longitude,
        address,
        img_proof,
        resolution_date
    } = data;

    // Status changes are handled by the lifecycle service so invalid transitions
    // cannot bypass history/audit recording through the generic admin update API.
    let lifecycleUpdated = null;
    if (status !== undefined && status !== null && status !== "") {
        lifecycleUpdated = await transitionComplaint({
            complaintId: Number(id),
            toStatus: status,
            actorId: Number(adminId),
            reason: data.reason || data.statusReason || null,
            fields: { title, description, category, priority, latitude, longitude, address, img_proof },
        });
    }

    if (lifecycleUpdated) {
        if (adminId) {
            await logAdminAction(adminId, 'UPDATE_COMPLAINT', `Updated complaint #${id} with status: ${status}`);
        }
        return lifecycleUpdated;
    }

    const query = `
        UPDATE complaint
        SET
            title = COALESCE($1, title),
            description = COALESCE($2, description),
            category = COALESCE($3, category),
            priority = COALESCE($4, priority),
            status = COALESCE($5, status),
            latitude = COALESCE($6, latitude),
            longitude = COALESCE($7, longitude),
            address = COALESCE($8, address),
            img_proof = COALESCE($9, img_proof),
            resolution_date = COALESCE($10, resolution_date)
        WHERE complaint_id = $11
        RETURNING *
    `;

    const values = [
        title ?? null,
        description ?? null,
        category ?? null,
        priority ?? null,
        // The lifecycle service already performs the status update. Keeping this
        // null prevents the legacy query from issuing a second status mutation.
        null,
        latitude ?? null,
        longitude ?? null,
        address ?? null,
        img_proof ?? null,
        resolution_date ?? null,
        id
    ];

    const { rows } = await pool.query(query, values);
    
    if (rows[0] && adminId) {
        await logAdminAction(adminId, 'UPDATE_COMPLAINT', `Updated complaint #${id} with status: ${status || 'unchanged'}`);
    }

    return rows[0] || lifecycleUpdated || null;
};


// Delete complaint
const deleteComplaint = async (id, adminId) => {
    const query = `
        DELETE FROM complaint
        WHERE complaint_id = $1
        RETURNING *
    `;

    const { rows } = await pool.query(query, [id]);
    
    if (rows[0] && adminId) {
        await logAdminAction(adminId, 'DELETE_COMPLAINT', `Deleted complaint #${id} titled: "${rows[0].title}"`);
    }

    return rows[0] || null;
};


module.exports = {
    getAllComplaints,
    getComplaintById,
    updateComplaint,
    deleteComplaint
};
