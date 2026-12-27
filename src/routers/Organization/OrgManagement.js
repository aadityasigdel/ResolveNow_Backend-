const express = require("express");
const router = express.Router();
const authenticateToken = require("../../middleware/AuthMiddleware");
const requireOrganization = require("../../middleware/OrgMiddleware");
const { markAsNoticed } = require("../../controllers/Organization/ComplaintNoticed");
const {
    getAllOrgComplaints, getOrganizationStats
} = require("../../controllers/Organization/OrgDashboard");
const { getAllOrganizations } = require("../../controllers/User");
const {
    declineReport,
} = require("../../controllers/Organization/DeclineComplaint");

const { getOrgById } = require("../../controllers/Organization/OrgProfile")
const { createUploadMiddleware } = require("../../middleware/uploadSecurity");
const { uploadImageAsset } = require("../../utils/cloudinary");

const uploadVerificationDocument = createUploadMiddleware("verification_document", {
    maxFileSize: 5 * 1024 * 1024,
    maxWidth: 4096,
    maxHeight: 4096,
});

// Organization applicants submit an image of their registration/license document.
router.post("/verification-document", authenticateToken, requireOrganization, uploadVerificationDocument, async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, message: "Verification document is required" });
        const asset = await uploadImageAsset(req.file.buffer, "resolvenow/organization-verification");
        const result = await require("../../db").query(
            `UPDATE users
             SET verification_document_url = $1, verification_document_public_id = $2,
                 organization_verification_status = 'pending_verification',
                 verification_reviewed_by = NULL, verification_reviewed_at = NULL,
                 verification_review_note = NULL
             WHERE user_id = $3 AND role = 'organization'
             RETURNING user_id, organization_verification_status, verification_document_url`,
            [asset.secureUrl, asset.publicId, req.user.user_id]
        );
        if (!result.rowCount) return res.status(404).json({ success: false, message: "Organization account not found" });
        return res.json({ success: true, organization: result.rows[0] });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Unable to upload verification document" });
    }
});

//Get all organization list
router.get("/all-orgs", authenticateToken, async (req, res) => {
    try {
        const orgs = await getAllOrganizations();
        res.json({ success: true, data: orgs });
    } catch (err) {
        res.status(500).json({ success: false, message: "Unable to load organizations right now. Please try again." });
    }
});

//get all complaints
router.post("/complaints/all", authenticateToken, requireOrganization, async (req, res) => {
    try {
        const { organization_id, page: rawPage, limit: rawLimit, search, status } = req.body;
        const page = parseInt(rawPage) || 1;
        const limit = parseInt(rawLimit) || 10;

        if (!organization_id) {
            return res.status(400).json({
                success: false,
                message: "organization_id is required"
            });
        }

        const data = await getAllOrgComplaints(organization_id, page, limit, { search, status });

        return res.json({
            success: true,
            ...data,
        });

    } catch (err) {
        console.error("Organization complaints error:", err);

        return res.status(500).json({
            success: false,
            message: err.message,
        });
    }
});

// Get  user by ID
router.get("/user/:id", authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);

        if (isNaN(id))
            return res
                .status(400)
                .json({ success: false, message: "Invalid user ID" });

        const user = await getOrgById(id);

        if (!user)
            return res
                .status(404)
                .json({ success: false, message: "User not found" });

        res.json({ success: true, user });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "Unable to load organization profile right now. Please try again." });
    }
});


// Decline complaint
router.post("/report/decline", authenticateToken, async (req, res) => {
    try {
        const { reportId, reason } = req.body; 
        const organizationId = req.user.user_id;

        if (!Number.isInteger(Number(reportId))) {
            return res.status(400).json({
                success: false,
                error: "Invalid complaint ID",
            });
        }

        if (!reason || reason.trim().length < 3) {
            return res.status(400).json({
                success: false,
                error: "Decline reason must be at least 3 characters",
            });
        }

        const data = await declineReport(Number(reportId), organizationId, reason.trim());

        res.status(200).json({
            success: true,
            data,
        });

    } catch (err) {
        console.error("declineReport error:", err.message);

        res.status(400).json({
            success: false,
            error: err.message,
        });
    }
});

//Mark Complaints as Noticed
router.post("/report/mark", authenticateToken, async (req, res) => {
    try {
        const { reportId, userId } = req.body; 
        const organizationId = req.user.user_id;

        if (!Number.isInteger(Number(reportId))) {
            return res.status(400).json({
                success: false,
                message: "Valid complaintId is required"
            });
        }

        if (!Number.isInteger(Number(userId))) {
            return res.status(400).json({
                success: false,
                message: "Valid userId is required"
            });
        }

        const result = await markAsNoticed(Number(reportId), Number(userId), organizationId);

        return res.status(200).json(result);

    } catch (err) {
        console.error("Mark Report Error:", err);

        return res.status(500).json({
            success: false,
            message: err.message || "Internal server error"
        });
    }
});

//get organization dashboard data
router.get("/dashboard/stats", authenticateToken, async (req, res) => {
    try {
        const organizationId = req.user.user_id;

        if (!organizationId) {
            return res.status(400).json({
                success: false,
                message: "Organization ID not found"
            });
        }

        const stats = await getOrganizationStats(organizationId);

        return res.status(200).json({
            success: true,
            data: stats
        });

    } catch (err) {
        console.error("Organization Stats Error:", err);

        return res.status(500).json({
            success: false,
            message: err.message || "Internal server error"
        });
    }
});
module.exports = router;
