const pool = require('../../db.js');

const createComplaint = async (data) => {
    const {
        user_id,
        title,
        description,
        category,
        priority,
        latitude,
        longitude,
        address,
        img_proof,
        img_proof_public_id
    } = data;

    const result = await pool.query(
        `INSERT INTO complaint 
        (user_id, title, description, category, priority, latitude, longitude, address, img_proof, img_proof_public_id, sla_due_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
          NOW() + CASE $5
            WHEN 'Urgent' THEN INTERVAL '4 hours'
            WHEN 'High' THEN INTERVAL '24 hours'
            WHEN 'Medium' THEN INTERVAL '72 hours'
            ELSE INTERVAL '168 hours'
          END)
        RETURNING *`,
        [
            user_id,
            title,
            description,
            category,
            priority,
            latitude,
            longitude,
            address,
            img_proof,
            img_proof_public_id
        ]
    );

    return result.rows[0];
};

module.exports = { createComplaint };
