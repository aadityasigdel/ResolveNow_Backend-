const pool = require("../db");
const { extractImageUrl } = require("../utils/cloudinary");


// get complaints Review
const getComplaintReviewsByComplaintId = async (req, res) => {
    const { complaintId } = req.params;

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 5;
    const offset = (page - 1) * limit;

    if (!complaintId || isNaN(complaintId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid complaint ID",
        });
    }

    try {
        const totalResult = await pool.query(
            `SELECT COUNT(*)::int AS total FROM feedback WHERE complaint_id = $1`,
            [complaintId]
        );

        const reportResult = await pool.query(
            `
            SELECT 
                r.report_status,
                r.decline_reason as decline_message,
                r.img_proof AS raw_img_proof,
                u.name AS organization_name
            FROM complaint_report r
            JOIN users u ON r.organization_id = u.user_id
            WHERE r.complaint_id = $1
            AND (r.report_status = 'Declined' OR r.img_proof IS NOT NULL OR r.report_status = 'Noticed')
            ORDER BY r.report_id DESC
            LIMIT 1
            `,
            [complaintId]
        );

        const reportRow = reportResult.rows[0] || null;
        if (reportRow) {
            const url = extractImageUrl(reportRow.raw_img_proof);
            reportRow.img_proof = url
                ? url
                : reportRow.raw_img_proof
                  ? reportRow.raw_img_proof.toString("base64")
                  : null;
            delete reportRow.raw_img_proof;
        }

        const result = await pool.query(
            `
            SELECT 
                f.feedback_id,
                f.rating,
                f.comment,
                f.created_at,
                u.user_id,
                u.name,
                CASE WHEN u.avatar IS NOT NULL THEN encode(u.avatar, 'base64') ELSE NULL END AS avatar
            FROM feedback f
            JOIN users u ON f.user_id = u.user_id
            WHERE f.complaint_id = $1
            ORDER BY f.created_at DESC
            LIMIT $2 OFFSET $3
            `,
            [complaintId, limit, offset]
        );

        return res.status(200).json({
            success: true,
            total: totalResult.rows[0]?.total || 0,
            count: result.rowCount,
            data: result.rows,
            report: reportRow,
        });

    } catch (error) {
        console.error("Error fetching complaint reviews:", error);
        
        const fs = require('fs');
        fs.appendFileSync('error_log.txt', `[${new Date().toISOString()}] Error: ${error.message}\nStack: ${error.stack}\n\n`);

        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
};


//create new review
const createReview = async (req, res) => {
    const { complaintId } = req.params;
    const { rating, comment } = req.body;
    const userId = req.user.user_id;

    if (!complaintId || isNaN(complaintId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid complaint ID",
        });
    }

    if (!rating || rating < 1 || rating > 5) {
        return res.status(400).json({
            success: false,
            message: "Rating must be between 1 and 5",
        });
    }

    try {
        const existing = await pool.query(
            `SELECT 1 FROM feedback 
             WHERE complaint_id = $1 AND user_id = $2`,
            [complaintId, userId]
        );

        if (existing.rowCount > 0) {
            return res.status(400).json({
                success: false,
                message: "You have already reviewed this complaint",
            });
        }

        const result = await pool.query(
            `
            WITH inserted AS (
                INSERT INTO feedback (complaint_id, user_id, rating, comment)
                VALUES ($1, $2, $3, $4)
                RETURNING feedback_id, complaint_id, user_id, rating, comment, created_at
            )
            SELECT
                i.feedback_id,
                i.complaint_id,
                i.user_id,
                i.rating,
                i.comment,
                i.created_at,
                u.name,
                CASE WHEN u.avatar IS NOT NULL THEN encode(u.avatar, 'base64') ELSE NULL END AS avatar
            FROM inserted i
            JOIN users u ON u.user_id = i.user_id
            `,
            [complaintId, userId, rating, comment]
        );

        return res.status(201).json({
            success: true,
            data: result.rows[0],
        });

    } catch (error) {
        console.error("Create review error:", error);
        return res.status(500).json({
            success: false,
            message: "Server error",
        });
    }
};

module.exports = {
    getComplaintReviewsByComplaintId,
    createReview,
};
