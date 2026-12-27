const pool = require("../../db");

const reportComplaint = async (complaintId, organizationId, reportedBy) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");
        

        const complaintExists = await client.query(
            `SELECT complaint_id, status 
             FROM complaint 
             WHERE complaint_id = $1`,
            [complaintId]
        );

        if (complaintExists.rowCount === 0) {
            throw new Error("Complaint not found");
        }

        if (complaintExists.rows[0].status === "Resolved") {
            throw new Error("Resolved complaints cannot be reported");
        }

        const organization = await client.query(
            `SELECT user_id FROM users
             WHERE user_id = $1 AND role = 'organization'
             AND organization_verification_status = 'verified'
             AND is_active = TRUE AND is_blocked = FALSE`,
            [organizationId]
        );
        if (organization.rowCount === 0) {
            throw new Error("This organization is not verified or available");
        }

      
        const exists = await client.query(
            `SELECT report_id 
             FROM complaint_report
             WHERE complaint_id = $1
             AND reported_by = $2`,
            [complaintId, reportedBy]
        );

        if (exists.rowCount > 0) {
            throw new Error("You have already reported this complaint");
        }

      
        const result = await client.query(
            `INSERT INTO complaint_report
             (complaint_id, organization_id, reported_by)
             VALUES ($1,$2,$3)
             RETURNING *`,
            [complaintId, organizationId, reportedBy]
        );

        const report = result.rows[0];

  
        await client.query(
            `UPDATE complaint
             SET status = 'Reported'
             WHERE complaint_id = $1
             AND status != 'Resolved'`,
            [complaintId]
        );

    
        await client.query(
            `INSERT INTO notification 
             (user_id, complaint_id, type, message)
             VALUES ($1, $2, 'complaint_reported',
             'A new complaint has been reported to your organization')`,
            [organizationId, complaintId]
        );

        await client.query("COMMIT");

        return report;

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

module.exports = { reportComplaint };
