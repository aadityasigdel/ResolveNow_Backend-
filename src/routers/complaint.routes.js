const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/AuthMiddleware");
const pool = require("../db");

const {
    getAllComplaints,
    getComplaintsByUserId,
} = require("../controllers/ComplaintManagement/Complaint");

const {
    createComplaint,
} = require("../controllers/ComplaintManagement/createComplaint");

const {
    reportComplaint,
} = require("../controllers/ComplaintManagement/ReportComplaint");

const {
    resolveComplaint,
} = require("../controllers/ComplaintManagement/ResolveComplaint");

const {
    deleteComplaint,
} = require("../controllers/ComplaintManagement/DeleteComplaint");

const {
    submitComplaintFlag,
} = require("../controllers/ComplaintManagement/FlagComplaint");

const ALLOWED_PRIORITIES = new Set(["Low", "Medium", "High", "Urgent"]);

const mapCreateComplaintError = (err) => {
    if (!err) {
        return { status: 500, message: "Unable to create complaint right now. Please try again." };
    }

    if (err.code === "23503") {
        return { status: 400, message: "Invalid user or related data provided." };
    }

    if (err.code === "23502") {
        return { status: 400, message: `Missing required field: ${err.column || "unknown"}.` };
    }

    if (err.code === "22P02") {
        return { status: 400, message: "Invalid complaint data format." };
    }

    if (typeof err.message === "string" && err.message.trim().length > 0) {
        return { status: 400, message: err.message };
    }

    return { status: 500, message: "Unable to create complaint right now. Please try again." };
};

const mapComplaintFlagError = (err) => {
    const rawMessage = typeof err?.message === "string" ? err.message : "";
    const message = rawMessage.toLowerCase();

    if (
        message.includes("already flagged") ||
        message.includes("cannot be flagged") ||
        message.includes("blocked users cannot flag")
    ) {
        return { status: 409, message: rawMessage };
    }

    if (
        message.includes("invalid") ||
        message.includes("not found")
    ) {
        return { status: 400, message: rawMessage };
    }


    if (err?.code === "23503") {
        return { status: 400, message: "Invalid complaint or user reference." };
    }

    if (err?.code === "23514") {
        return { status: 400, message: "Flag reason or status violates database constraints." };
    }

    if (err?.code === "23505") {
        return { status: 409, message: "You have already flagged this complaint." };
    }

    if (err?.code === "42P01") {
        return { status: 500, message: "Flagging is not configured correctly (missing complaint_flag table)." };
    }

    if (err?.code === "42703") {
        return { status: 500, message: "Flagging is not configured correctly (missing moderation columns)." };
    }

    if (rawMessage.trim().length > 0) {
        return { status: 400, message: rawMessage };
    }

    return { status: 500, message: "Unable to submit complaint flag right now. Please try again." };
};




const { createUploadMiddleware } = require("../middleware/uploadSecurity");
const { uploadImageAsset } = require("../utils/cloudinary");

// Secure upload middleware for complaint creation (optional image)
const uploadComplaintImage = createUploadMiddleware("img_proof", {
    required: false,
    maxDimension: 4096,
    limitErrorMessage: "Image must be 5MB or smaller",
});

// Secure upload middleware for complaint resolution (mandatory proof)
const uploadResolutionImage = createUploadMiddleware("img_proof", {
    required: true,
    requiredMessage: "Image proof is required to resolve complaint",
    maxDimension: 4096,
    limitErrorMessage: "Image must be 5MB or smaller",
});



// Get all complaints
router.get("/all", authenticateToken, async (req, res) => {
    try {
        const data = await getAllComplaints();

        res.status(200).json({
            success: true,
            data: data || [],
        });

    } catch (err) {
        res.status(500).json({
            success: false,
            message: "Unable to load complaints right now. Please try again.",
            error: "Unable to load complaints right now. Please try again.",
        });
    }
});

// Get user by ID
router.get("/user/:id", authenticateToken, async (req, res) => {
    try {
        const userId = Number(req.params.id);
        const requesterId = Number(req.user.user_id || req.user.id);
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;

        if (!Number.isInteger(userId) || userId < 1) {
            return res.status(400).json({ success: false, message: "Invalid user ID" });
        }

        if (page < 1 || limit < 1 || limit > 100) {
            return res.status(400).json({ success: false, message: "Invalid pagination parameters" });
        }

        // Object-level authorization: the URL cannot be used to enumerate
        // another citizen's private complaints.
        if (requesterId !== userId && req.user.role !== "admin") {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to view these complaints",
            });
        }

        const data = await getComplaintsByUserId(userId, page, limit);

        res.status(200).json({
            success: true,
            ...data,
        });
    } catch (err) {
        res.status(500).json({
            success: false,
            message: "Unable to load this user's complaints right now. Please try again.",
            error: "Unable to load this user's complaints right now. Please try again.",
        });
    }
});



// Create compaint

router.post(
    "/create",
    authenticateToken,
    uploadComplaintImage,
    async (req, res) => {
        try {
            const {
                title,
                description,
                category,
                priority,
                address,
                latitude,
                longitude,
            } = req.body;


            const userCheck = await pool.query(
                "SELECT istrackerverified FROM users WHERE user_id = $1",
                [req.user.user_id]
            );

            const trimmedTitle = typeof title === "string" ? title.trim() : "";
            const trimmedDescription = typeof description === "string" ? description.trim() : "";

            if (userCheck.rows.length > 0 && userCheck.rows[0].istrackerverified === false) {
                return res.status(403).json({
                    success: false,
                    error: "You must verify your email address before posting a complaint.",
                });
            }

            if (!trimmedTitle || !trimmedDescription) {
                return res.status(400).json({
                    success: false,
                    error: "Title and description are required",
                });
            }

            if (trimmedTitle.length < 5) {
                return res.status(400).json({
                    success: false,
                    error: "Title must be at least 5 characters",
                });
            }

            if (trimmedDescription.length < 10) {
                return res.status(400).json({
                    success: false,
                    error: "Description must be at least 10 characters",
                });
            }

            const trimmedCategory = typeof category === "string" ? category.trim() : "";
            if (!trimmedCategory) {
                return res.status(400).json({
                    success: false,
                    error: "Category is required",
                });
            }

            const normalizedPriority = typeof priority === "string" && priority.trim()
                ? priority.trim()
                : "Medium";
            if (!ALLOWED_PRIORITIES.has(normalizedPriority)) {
                return res.status(400).json({
                    success: false,
                    error: "Priority must be one of: Low, Medium, High, or Urgent",
                });
            }

            const normalizedLatitude =
                latitude !== undefined && latitude !== null && latitude !== ""
                    ? Number(latitude)
                    : null;
            const normalizedLongitude =
                longitude !== undefined && longitude !== null && longitude !== ""
                    ? Number(longitude)
                    : null;

            if (
                (normalizedLatitude !== null && Number.isNaN(normalizedLatitude)) ||
                (normalizedLongitude !== null && Number.isNaN(normalizedLongitude))
            ) {
                return res.status(400).json({
                    success: false,
                    error: "Latitude and longitude must be valid numbers",
                });
            }

            if (normalizedLatitude !== null && (normalizedLatitude < -90 || normalizedLatitude > 90)) {
                return res.status(400).json({
                    success: false,
                    error: "Latitude must be between -90 and 90",
                });
            }

            if (normalizedLongitude !== null && (normalizedLongitude < -180 || normalizedLongitude > 180)) {
                return res.status(400).json({
                    success: false,
                    error: "Longitude must be between -180 and 180",
                });
            }

            if ((normalizedLatitude === null) !== (normalizedLongitude === null)) {
                return res.status(400).json({
                    success: false,
                    error: "Both latitude and longitude are required when location is provided",
                });
            }

            let imgProofValue = null;
            let imageAsset = null;
            if (req.file?.buffer) {
                imageAsset = await uploadImageAsset(
                    req.file.buffer,
                    "resolvenow/complaints"
                );
                imgProofValue = Buffer.from(imageAsset.secureUrl, "utf8");
            }

            const data = await createComplaint({
                title: trimmedTitle,
                description: trimmedDescription,
                category: trimmedCategory,
                priority: normalizedPriority,
                address: typeof address === "string" ? address.trim() : address,
                latitude: normalizedLatitude,
                longitude: normalizedLongitude,
                img_proof: imgProofValue,
                img_proof_public_id: imageAsset?.publicId,
                user_id: req.user.user_id,
            });

            res.status(201).json({
                success: true,
                data,
            });

        } catch (err) {
            const { status, message } = mapCreateComplaintError(err);
            res.status(status).json({
                success: false,
                message,
                error: message,
            });
        }
    }
);



// Report complaint to organization

router.post("/report", authenticateToken, async (req, res) => {
    try {
        const { complaintId, organizationId } = req.body;
        const userId = req.user.user_id;

        if (
            !Number.isInteger(Number(complaintId)) ||
            !Number.isInteger(Number(organizationId))
        ) {
            return res.status(400).json({
                success: false,
                message: "Complaint ID and organization ID must be valid numbers.",
                error: "Complaint ID and organization ID must be valid numbers.",
            });
        }

        const data = await reportComplaint(
            Number(complaintId),
            Number(organizationId),
            userId
        );

        res.status(201).json({
            success: true,
            data,
        });

    } catch (err) {
        res.status(400).json({
            success: false,
            error: err.message,
        });
    }
});

// Flag complaint for moderation
router.post("/flag", authenticateToken, async (req, res) => {
    try {
        const { complaintId, reasonCode, reasonText } = req.body;
        const parsedComplaintId = Number(complaintId);

        if (!Number.isInteger(parsedComplaintId)) {
            return res.status(400).json({
                success: false,
                error: "Invalid complaint ID",
            });
        }

        if (!reasonCode || typeof reasonCode !== "string") {
            return res.status(400).json({
                success: false,
                error: "reasonCode is required",
            });
        }

        const result = await submitComplaintFlag(
            parsedComplaintId,
            req.user.user_id,
            reasonCode.trim(),
            typeof reasonText === "string" ? reasonText.trim() : ""
        );

        return res.status(201).json({
            success: true,
            data: result,
        });
    } catch (err) {
        const mapped = mapComplaintFlagError(err);
        return res.status(mapped.status).json({
            success: false,
            message: mapped.message,
            error: mapped.message,
        });
    }
});



// Mark complaint as resolved
router.post(
    "/report/resolve",
    authenticateToken,
    uploadResolutionImage,
    async (req, res) => {
        try {
            const { complaintId } = req.body;

            if (!Number.isInteger(Number(complaintId))) {
                return res.status(400).json({
                    success: false,
                    error: "Invalid complaint ID",
                });
            }

            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    error: "Image proof is required to resolve complaint",
                });
            }

            const imageAsset = await uploadImageAsset(
                req.file.buffer,
                "resolvenow/resolutions"
            );
            const imgProofValue = Buffer.from(imageAsset.secureUrl, "utf8");

            const data = await resolveComplaint(
                Number(complaintId),
                imgProofValue,
                req.user.user_id,
                imageAsset.publicId
            );

            res.status(200).json({
                success: true,
                data,
            });

        } catch (err) {
            const status = err.message.includes("not authorized") ? 403
                : err.message.includes("not found") ? 404
                    : 400;
            res.status(status).json({
                success: false,
                error: err.message,
            });
        }
    }
);


// Delete complaints
router.delete("/:complaintId", authenticateToken, async (req, res) => {
    try {
        const complaintId = Number(req.params.complaintId);
        const userId = req.user.user_id;

        if (!Number.isInteger(complaintId)) {
            return res.status(400).json({
                success: false,
                error: "Invalid complaint ID",
            });
        }

        const data = await deleteComplaint(complaintId, userId);

        res.status(200).json({
            success: true,
            data,
        });

    } catch (err) {
        const status = err.message.includes("not authorized") ? 403
            : err.message.includes("not found") ? 404
                : 400;
        res.status(status).json({
            success: false,
            error: err.message,
        });
    }
});

module.exports = router;
