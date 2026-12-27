const pool = require('../../db');

//resolve complaint
const resolveComplaint = async (complaintId, imgProof, requestingUserId, imgProofPublicId = null) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const complaintCheck = await client.query(
            `SELECT complaint_id, status, user_id
             FROM complaint
             WHERE complaint_id = $1`,
            [complaintId]
        );

        if (complaintCheck.rowCount === 0) {
            throw new Error("Complaint not found");
        }

        const complaint = complaintCheck.rows[0];

        // P0K-01: only the original complainant may resolve their own complaint.
        // Ownership is derived from the complaint row fetched above, never from
        // a client-supplied value, and checked before any status or image mutation.
        if (complaint.user_id !== requestingUserId) {
            throw new Error("You are not authorized to resolve this complaint");
        }

        if (complaint.status === "Resolved") {
            throw new Error("Complaint already resolved");
        }

        if (complaint.status === "Declined") {
            throw new Error("Declined complaints cannot be resolved");
        }

        const approvedReport = await client.query(
            `SELECT report_id
             FROM complaint_report
             WHERE complaint_id = $1
             AND report_status = 'Noticed'`,
            [complaintId]
        );

        if (approvedReport.rowCount === 0) {
            throw new Error("Complaint has not been noticed by the organization.");
        }

        const reportId = approvedReport.rows[0].report_id;

  
        if (!imgProof) {
            throw new Error("Image proof is required to resolve the complaint.");
        }

        await client.query(
            `UPDATE complaint_report
             SET img_proof = $1, img_proof_public_id = $3
             WHERE report_id = $2`,
            [imgProof, reportId, imgProofPublicId]
        );


        const result = await client.query(
            `UPDATE complaint 
             SET status = 'Resolved',
                 resolution_date = NOW()
             WHERE complaint_id = $1
             RETURNING *`,
            [complaintId]
        );

        await client.query(
            `INSERT INTO notification 
             (user_id, complaint_id, type, message)
             VALUES ($1, $2, 'complaint_resolved',
             'Your complaint has been successfully resolved with proof.')`,
            [complaint.user_id, complaintId]
        );

        await client.query("COMMIT");

        return result.rows[0];

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

module.exports = { resolveComplaint };
