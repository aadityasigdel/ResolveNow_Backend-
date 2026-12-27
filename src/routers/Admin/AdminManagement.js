const express = require("express");
const router = express.Router();
const authenticateToken = require("../../middleware/AuthMiddleware");
const requireAdmin = require("../../middleware/AdminMiddleware");
const { adminData, getAdminLogs } = require("../../controllers/Admin/AdminDashboard");


const {
    getAllUsers,
    getUserById,
    createUser,
    updateUser,
    switchRole,
    changePassword,
    setUserBlockStatus,
} = require("../../controllers/Admin/UserManagement");

const {
    getAllComplaints,
    getComplaintById,
    updateComplaint,
    deleteComplaint,
} = require("../../controllers/Admin/ComplaintManagement");
const { assignComplaint } = require("../../services/complaintAssignment");
const { getComplaintStatusHistory } = require("../../services/complaintLifecycle");

const {
    generateReportSnapshot, getAllReports, deleteReportSnapshot
} = require("../../controllers/Admin/ReportGeneration");

const {
    listComplaintFlags,
    getComplaintFlagById,
    decideComplaintFlag,
} = require("../../controllers/Admin/ComplaintModeration");



// Get all complaints 
router.get("/complaints", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const { search, status, category, date } = req.query;

        if (page < 1 || limit < 1 || limit > 100) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination parameters",
            });
        }

        const { complaints, total } = await getAllComplaints(page, limit, {
            search,
            status,
            category,
            date,
        });

        res.json({
            success: true,
            complaints,
            pagination: {
                currentPage: page,
                totalPages: Math.ceil(total / limit),
                totalItems: total,
                itemsPerPage: limit,
            },
        });
    } catch (err) {
        res.status(500).json({ 
            success: false, 
            message: err.message || "Unable to load complaints right now. Please try again.",
            error: process.env.NODE_ENV === "development" ? err.stack : undefined
        });
    }
});

router.get("/organizations/verifications", authenticateToken, requireAdmin, async (req, res) => {
    const result = await require("../../db").query(
        `SELECT user_id, name, email, org_type, org_description,
                verification_document_url, organization_verification_status,
                verification_review_note, created_at
         FROM users WHERE role = 'organization'
         ORDER BY CASE organization_verification_status WHEN 'pending_verification' THEN 0 ELSE 1 END, created_at DESC`
    );
    return res.json({ success: true, organizations: result.rows });
});

router.patch("/organizations/:id/verification", authenticateToken, requireAdmin, async (req, res) => {
    const organizationId = Number(req.params.id);
    const status = req.body?.status;
    const allowed = ['pending_verification', 'under_review', 'verified', 'rejected', 'suspended'];
    if (!Number.isInteger(organizationId) || !allowed.includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid organization or verification status' });
    }
    const result = await require("../../db").query(
        `UPDATE users SET organization_verification_status = $1,
                verification_reviewed_by = $2, verification_reviewed_at = NOW(),
                verification_review_note = $3
         WHERE user_id = $4 AND role = 'organization'
         RETURNING user_id, name, email, organization_verification_status,
                   verification_review_note, verification_reviewed_at`,
        [status, req.user.user_id, typeof req.body.note === 'string' ? req.body.note.trim() : null, organizationId]
    );
    if (result.rowCount === 0) return res.status(404).json({ success: false, message: 'Organization not found' });
    return res.json({ success: true, organization: result.rows[0] });
});

// Get complaint status history before the generic :id route.
router.get("/complaints/:id/history", authenticateToken, requireAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) return res.status(400).json({ success: false, message: "Invalid complaint ID" });
    try {
        const history = await getComplaintStatusHistory(id);
        return res.json({ success: true, history });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Unable to load complaint history" });
    }
});

// Get complaint by ID
router.get(
    "/complaints/:id",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);

            if (isNaN(id))
                return res
                    .status(400)
                    .json({ success: false, message: "Invalid complaint ID" });

            const complaint = await getComplaintById(id);

            if (!complaint)
                return res
                    .status(404)
                    .json({ success: false, message: "Complaint not found" });

            res.json({ success: true, complaint });
        } catch (err) {
            res.status(500).json({ success: false, message: "Unable to load complaint details right now. Please try again." });
        }
    },
);

// Update complaint
router.put(
    "/complaints/:id",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);

            if (isNaN(id))
                return res
                    .status(400)
                    .json({ success: false, message: "Invalid complaint ID" });

            const updatedComplaint = await updateComplaint(id, req.body, req.user.user_id);


            res.json({ success: true, complaint: updatedComplaint });
        } catch (err) {
            if (err.code === "INVALID_COMPLAINT_TRANSITION") {
                return res.status(409).json({ success: false, message: err.message });
            }
            if (err.code === "COMPLAINT_NOT_FOUND") {
                return res.status(404).json({ success: false, message: err.message });
            }
            res.status(500).json({ success: false, message: "Unable to update complaint right now. Please try again." });
        }
    },
);

// Assign a complaint to an active organization or administrator.
router.post(
    "/complaints/:id/assign",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const complaintId = parseInt(req.params.id, 10);
            const assigneeId = parseInt(req.body.assigneeId, 10);
            if (Number.isNaN(complaintId) || Number.isNaN(assigneeId)) {
                return res.status(400).json({ success: false, message: "Valid complaint ID and assigneeId are required" });
            }

            const assignment = await assignComplaint({
                complaintId,
                assigneeId,
                assignedBy: req.user.user_id,
                reason: typeof req.body.reason === "string" ? req.body.reason.trim() : null,
            });
            return res.status(201).json({ success: true, assignment });
        } catch (err) {
            const statusByCode = {
                COMPLAINT_NOT_FOUND: 404,
                ASSIGNEE_NOT_FOUND: 404,
                INVALID_ASSIGNMENT_INPUT: 400,
                INVALID_ASSIGNEE: 422,
            };
            return res.status(statusByCode[err.code] || 500).json({
                success: false,
                message: statusByCode[err.code] ? err.message : "Unable to assign complaint right now.",
            });
        }
    },
);

// Delete complaint
router.delete(
    "/complaints/:id",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);

            if (isNaN(id))
                return res
                    .status(400)
                    .json({ success: false, message: "Invalid complaint ID" });

            await deleteComplaint(id, req.user.user_id);


            res.json({
                success: true,
                message: "Complaint deleted successfully",
            });
        } catch (err) {
            res.status(500).json({ success: false, message: "Unable to delete complaint right now. Please try again." });
        }
    },
);



// Create user
router.post("/user", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { name, email, password, role } = req.body;
        const user = await createUser(name, email, password, role, req.user.user_id);

        res.json({ success: true, user });
    } catch (err) {
        res.status(500).json({ success: false, message: "Unable to create user right now. Please try again." });
    }
});

//update user
router.put("/user/:id", authenticateToken, async (req, res) => {
    try {
        if (req.user.user_id != req.params.id && req.user.role !== "admin")
            return res
                .status(403)
                .json({ success: false, message: "You are not authorized to update this user." });

        const contactNumber = typeof req.body.contact_number === "string"
            ? req.body.contact_number.trim()
            : "";

        if (contactNumber) {
            const phoneRegex = /^[0-9+()\-\s]{7,20}$/;
            if (!phoneRegex.test(contactNumber)) {
                return res
                    .status(400)
                    .json({ success: false, message: "Please enter a valid contact number" });
            }
        }

        const payload = {
            ...req.body,
            contact_number: contactNumber,
        };
        const updated = await updateUser(req.params.id, payload, req.user.user_id);

        res.json({ success: true, user: updated });
    } catch (err) {
        res.status(500).json({ success: false, message: "Unable to update user right now. Please try again." });
    }
});

// Get all users 
router.get("/user", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const { search, role } = req.query;
        if (page < 1 || limit < 1 || limit > 100) {
            return res.status(400).json({
                success: false,
                message: "Invalid pagination parameters",
            });
        }

        const { users, total } = await getAllUsers(page, limit, { search, role });

        res.json({
            success: true,
            users,
            pagination: {
                currentPage: page,
                totalPages: Math.ceil(total / limit),
                totalItems: total,
                itemsPerPage: limit,
            },
        });
    } catch (err) {
        res.status(500).json({ 
            success: false, 
            message: err.message || "Unable to load users right now. Please try again.",
            error: process.env.NODE_ENV === "development" ? err.stack : undefined
        });
    }
});

// Get single user
router.get("/user/:id", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);

        if (isNaN(id))
            return res
                .status(400)
                .json({ success: false, message: "Invalid user ID" });

        const user = await getUserById(id);

        if (!user)
            return res
                .status(404)
                .json({ success: false, message: "User not found" });

        res.json({ success: true, user });
    } catch (err) {
        res.status(500).json({ success: false, message: "Unable to load user details right now. Please try again." });
    }
});

// Switch user role
router.put("/:id/role", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);

        if (isNaN(id))
            return res
                .status(400)
                .json({ success: false, message: "Invalid user ID" });

        const user = await switchRole(id, req.body.role, req.user.user_id);


        res.json({ success: true, user });
    } catch (err) {
        res.status(500).json({ success: false, message: "Unable to update user role right now. Please try again." });
    }
});

// Change password
router.put("/:id/password", authenticateToken, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);

        if (isNaN(id))
            return res
                .status(400)
                .json({ success: false, message: "Invalid user ID" });

        if (req.user.user_id != id && req.user.role !== "admin")
            return res
                .status(403)
                .json({ success: false, message: "You are not authorized to change this user's password." });

        await changePassword(id, req.body.newPassword, req.user.user_id);


        res.json({ success: true, message: "Password updated successfully" });
    } catch (err) {
        res.status(500).json({ success: false, message: "Unable to change password right now. Please try again." });
    }
});

// Block or unblock user
router.put("/user/:id/block", authenticateToken, requireAdmin, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const { isBlocked } = req.body;

        if (isNaN(id)) {
            return res
                .status(400)
                .json({ success: false, message: "Invalid user ID" });
        }

        if (typeof isBlocked !== "boolean") {
            return res
                .status(400)
                .json({ success: false, message: "isBlocked must be a boolean" });
        }

        if (req.user.user_id === id && isBlocked) {
            return res
                .status(400)
                .json({ success: false, message: "You cannot block your own account" });
        }

        const user = await setUserBlockStatus(id, isBlocked, req.user.user_id);

        if (!user) {
            return res
                .status(404)
                .json({ success: false, message: "User not found" });
        }

        return res.json({
            success: true,
            message: isBlocked ? "User blocked successfully" : "User unblocked successfully",
            user,
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: "Unable to update block status right now. Please try again." });
    }
});

// Report generation 
router.post(
    "/reports/generate/:reportTypeId",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const reportTypeId = parseInt(req.params.reportTypeId, 10);

            if (isNaN(reportTypeId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid report type ID",
                });
            }

            const { startDate, endDate, timeframe } = req.body;

            if (startDate && endDate) {
                if (new Date(endDate) < new Date(startDate)) {
                    return res.status(400).json({
                        success: false,
                        message: "End date must be after start date",
                    });
                }
            }

            const snapshot = await generateReportSnapshot(
                reportTypeId,
                req.user.user_id,
                {
                    startDate,
                    endDate,
                    timeframe: timeframe || "all",
                }
            );

            res.json({
                success: true,
                snapshot,
            });
        } catch (err) {
            if (
                err.message?.includes("Invalid timeframe") ||
                err.message?.includes("Invalid date format") ||
                err.message?.includes("Invalid report type")
            ) {
                return res.status(400).json({
                    success: false,
                    message: err.message,
                });
            }

            res.status(500).json({
                success: false,
                message: "Unable to generate report right now. Please try again.",
            });
        }
    }
);


//get reports data
router.get(
    "/reports/snapshots",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const reports = await getAllReports();
            res.json({ success: true, snapshots: reports });
        } catch (err) {
            res.status(500).json({ success: false, message: "Unable to load report snapshots right now. Please try again." });
        }
    }
);

//delete reports data 
router.delete(
    "/reports/snapshots/:id",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const id = req.params.id;
            const result = await deleteReportSnapshot(id);

            if (!result) {
                return res.status(404).json({
                    success: false,
                    message: "Report snapshot not found",
                });
            }

            res.json({
                success: true,
                message: "Report snapshot deleted successfully",
            });
        } catch (err) {
            res.status(500).json({ success: false, message: "Unable to delete report snapshot right now. Please try again." });
        }
    }
);

//get dashboard data fro admin
router.get(
    "/dashboard",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const data = await adminData();

            res.json({
                success: true,
                ...data,
            });
        } catch (err) {
            res.status(500).json({
                success: false,
                message: "Unable to load admin dashboard right now. Please try again.",
            });
        }
    }
);

// Get admin logs
router.get(
    "/logs",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const page = parseInt(req.query.page, 10) || 1;
            const limit = parseInt(req.query.limit, 10) || 6;

            if (page < 1 || limit < 1 || limit > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid pagination parameters",
                });
            }

            const { logs, total } = await getAdminLogs(page, limit);
            const totalPages = Math.max(1, Math.ceil(total / limit));

            res.json({
                success: true,
                logs,
                pagination: {
                    currentPage: page,
                    totalPages,
                    totalItems: total,
                    itemsPerPage: limit,
                },
            });
        } catch (err) {
            res.status(500).json({ success: false, message: "Unable to load admin logs right now. Please try again." });
        }
    }
);

// Export report as PDF
router.get(
    "/reports/snapshots/:id/pdf",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const reportId = req.params.id;
            
            if (!reportId) {
                return res.status(400).json({
                    success: false,
                    message: "Report ID is required"
                });
            }

            const { generateReportPDF } = require("../../utils/pdfGenerator");
            const pdfDoc = await generateReportPDF(reportId);

            
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="report-${reportId}-${new Date().getTime()}.pdf"`);

       
            pdfDoc.pipe(res);
            pdfDoc.end();

        } catch (err) {
            res.status(500).json({
                success: false,
                message: err.message || "Failed to generate PDF"
            });
        }
    }
);

// List complaint flags 
router.get(
    "/flags",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const page = parseInt(req.query.page, 10) || 1;
            const limit = parseInt(req.query.limit, 10) || 20;
            const status = (req.query.status || "open").toString();
            const userId = req.query.userId;

            if (page < 1 || limit < 1 || limit > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid pagination parameters",
                });
            }

            const { flags, total } = await listComplaintFlags(page, limit, status, userId);

            return res.json({
                success: true,
                flags,
                pagination: {
                    currentPage: page,
                    totalPages: Math.ceil(total / limit),
                    totalItems: total,
                    itemsPerPage: limit,
                },
            });
        } catch (err) {
            return res.status(500).json({ success: false, message: "Unable to load moderation flags right now. Please try again." });
        }
    }
);

// Get single complaint flag 
router.get(
    "/flags/:flagId",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const flagId = parseInt(req.params.flagId, 10);
            if (isNaN(flagId)) {
                return res.status(400).json({ success: false, message: "Invalid flag ID" });
            }

            const flag = await getComplaintFlagById(flagId);
            if (!flag) {
                return res.status(404).json({ success: false, message: "Flag not found" });
            }

            return res.json({ success: true, flag });
        } catch (err) {
            return res.status(500).json({ success: false, message: "Unable to load moderation flag details right now. Please try again." });
        }
    }
);

// Decide moderation
router.patch(
    "/flags/:flagId/decision",
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const flagId = parseInt(req.params.flagId, 10);
            const { decision, resolutionNote } = req.body;

            if (isNaN(flagId)) {
                return res.status(400).json({ success: false, message: "Invalid flag ID" });
            }

            if (!decision || typeof decision !== "string") {
                return res.status(400).json({ success: false, message: "decision is required" });
            }

            const result = await decideComplaintFlag(
                flagId,
                decision,
                typeof resolutionNote === "string" ? resolutionNote.trim() : "",
                req.user.user_id
            );

            return res.json({ success: true, data: result });
        } catch (err) {
            console.error("Flag moderation decision failed", {
                flagId: req.params.flagId,
                decision: req.body?.decision,
                adminId: req.user?.user_id,
                error: err.message,
                stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
            });

            if (err.message.includes("Invalid") || err.message.includes("already") || err.message.includes("not found")) {
                return res.status(400).json({ success: false, message: err.message });
            }

            return res.status(500).json({
                success: false,
                message: "Unable to process moderation decision right now. Please try again.",
                error: process.env.NODE_ENV === "development" ? err.message : undefined,
            });
        }
    }
);

module.exports = router;

