const request = require("supertest");
const express = require("express");
const sharp = require("sharp");
const jwt = require("jsonwebtoken");
const pool = require("../../src/db");

const JWT_SECRET = process.env.JWT_SECRET || "test-secret";
// Matches the mocked complaint owner (user_id: 1) used by the pool.connect
// mock below for the SELECT complaint_id, status, user_id query.
const resolveOwnerToken = jwt.sign(
    { user_id: 1, role: "citizen", email: "owner@example.com" },
    JWT_SECRET,
    { expiresIn: "1h" }
);
const {
    detectImageMime,
    verifyImageBuffer,
    sanitizeImage,
} = require("../../src/middleware/uploadSecurity");

// Setup Express app mirroring production route tree
const app = express();
app.use(express.json());
app.use("/api", require("../../src/routers/RoutePath"));

describe("P0-G: Backend Upload Security & Hardening Test Suite", () => {
    let validJpegBuffer;
    let validPngBuffer;
    let validWebpBuffer;
    let oversizedBuffer;
    let textScriptBuffer;
    let pdfBuffer;
    let nonImageBinaryBuffer;
    let corruptJpegBuffer;
    let polyglotBuffer;

    beforeAll(async () => {
        // Generate authentic test images via sharp
        validJpegBuffer = await sharp({
            create: { width: 32, height: 32, channels: 3, background: { r: 255, g: 0, b: 0 } }
        }).jpeg().toBuffer();

        validPngBuffer = await sharp({
            create: { width: 32, height: 32, channels: 4, background: { r: 0, g: 255, b: 0, alpha: 1 } }
        }).png().toBuffer();

        validWebpBuffer = await sharp({
            create: { width: 32, height: 32, channels: 3, background: { r: 0, g: 0, b: 255 } }
        }).webp().toBuffer();

        // 5.5 MiB buffer to test size boundary
        oversizedBuffer = Buffer.alloc(5.5 * 1024 * 1024, 0xAA);

        // Adversarial fixtures
        textScriptBuffer = Buffer.from("#!/bin/sh\necho test_disallowed_shell_script");
        pdfBuffer = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj");
        nonImageBinaryBuffer = Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0A, 0x0B, 0x0C, 0x0D]);

        // Corrupted JPEG: Valid header bytes followed by invalid garbage
        corruptJpegBuffer = Buffer.concat([
            Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01]),
            Buffer.from("corrupted random data that cannot be decoded as jpeg raster")
        ]);

        // Polyglot: Valid PNG header and chunks followed by script comment trailer
        polyglotBuffer = Buffer.concat([
            validPngBuffer,
            Buffer.from("<script>alert('polyglot_payload')</script>")
        ]);
    });

    beforeEach(() => {
        vi.clearAllMocks();
        pool.query = vi.fn().mockImplementation((query, values) => {
            const sql = typeof query === "string" ? query : (query.text || "");
            
            if (sql.includes("INSERT INTO complaint")) {
                return Promise.resolve({
                    rows: [{
                        complaint_id: 101,
                        title: values ? values[1] : "Test Complaint",
                        img_proof: values ? values[8] : null
                    }],
                    rowCount: 1
                });
            }

            if (sql.includes("SELECT complaint_id, status, user_id FROM complaint")) {
                return Promise.resolve({
                    rows: [{ complaint_id: 101, status: "Pending", user_id: 1 }],
                    rowCount: 1
                });
            }

            if (sql.includes("SELECT report_id FROM complaint_report")) {
                return Promise.resolve({
                    rows: [{ report_id: 1 }],
                    rowCount: 1
                });
            }

            if (sql.includes("INSERT INTO messages")) {
                return Promise.resolve({
                    rows: [{ message_id: 201, conversation_id: 1, content: "Test" }],
                    rowCount: 1
                });
            }

            if (sql.includes("UPDATE users")) {
                return Promise.resolve({
                    rows: [{ user_id: 1 }],
                    rowCount: 1
                });
            }

            if (sql.includes("SELECT avatar FROM users")) {
                return Promise.resolve({
                    rows: [{ avatar: validPngBuffer }],
                    rowCount: 1
                });
            }

            if (sql.includes("SELECT img_proof FROM complaint")) {
                return Promise.resolve({
                    rows: [{ img_proof: validJpegBuffer }],
                    rowCount: 1
                });
            }

            return Promise.resolve({ rows: [{ id: 1 }], rowCount: 1 });
        });

        pool.connect = vi.fn().mockResolvedValue({
            query: vi.fn().mockImplementation((query) => {
                const sql = typeof query === "string" ? query : (query.text || "");
                if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
                    return Promise.resolve();
                }
                // Matched as two substrings (not one contiguous phrase) because the
                // real query is a multi-line template literal with indentation between
                // "user_id" and "FROM complaint" — a single-space substring never matched
                // this mock, which previously masked the gap silently (P0K-01 verification).
                if (sql.includes("SELECT complaint_id, status, user_id") && sql.includes("FROM complaint")) {
                    return Promise.resolve({
                        rows: [{ complaint_id: 101, status: "Pending", user_id: 1 }],
                        rowCount: 1
                    });
                }
                if (sql.includes("SELECT report_id FROM complaint_report")) {
                    return Promise.resolve({
                        rows: [{ report_id: 1 }],
                        rowCount: 1
                    });
                }
                return Promise.resolve({ rows: [{ id: 1 }], rowCount: 1 });
            }),
            release: vi.fn()
        });
    });

    // =========================================================================
    // 1. Shared Upload Security Utilities Unit Tests
    // =========================================================================
    describe("1. Shared Upload Utilities (detectImageMime, verifyImageBuffer, sanitizeImage)", () => {
        it("detectImageMime: correctly identifies JPEG, PNG, and WebP signatures", () => {
            expect(detectImageMime(validJpegBuffer)).toBe("image/jpeg");
            expect(detectImageMime(validPngBuffer)).toBe("image/png");
            expect(detectImageMime(validWebpBuffer)).toBe("image/webp");
        });

        it("detectImageMime: returns null for non-image or short buffers", () => {
            expect(detectImageMime(textScriptBuffer)).toBeNull();
            expect(detectImageMime(pdfBuffer)).toBeNull();
            expect(detectImageMime(nonImageBinaryBuffer)).toBeNull();
            expect(detectImageMime(Buffer.from("short"))).toBeNull();
            expect(detectImageMime(null)).toBeNull();
        });

        it("verifyImageBuffer: passes authentic images when claimed MIME matches detected MIME", () => {
            const jpegCheck = verifyImageBuffer(validJpegBuffer, "image/jpeg");
            expect(jpegCheck.valid).toBe(true);
            expect(jpegCheck.detectedMime).toBe("image/jpeg");

            const pngCheck = verifyImageBuffer(validPngBuffer, "image/png");
            expect(pngCheck.valid).toBe(true);
            expect(pngCheck.detectedMime).toBe("image/png");

            const webpCheck = verifyImageBuffer(validWebpBuffer, "image/webp");
            expect(webpCheck.valid).toBe(true);
            expect(webpCheck.detectedMime).toBe("image/webp");
        });

        it("verifyImageBuffer: rejects MIME spoofing (shell script claimed as image/jpeg)", () => {
            const check = verifyImageBuffer(textScriptBuffer, "image/jpeg");
            expect(check.valid).toBe(false);
            expect(check.error).toContain("File content does not match a valid image signature");
        });

        it("verifyImageBuffer: rejects MIME mismatch (PNG file claimed as image/jpeg)", () => {
            const check = verifyImageBuffer(validPngBuffer, "image/jpeg");
            expect(check.valid).toBe(false);
            expect(check.error).toContain("MIME type mismatch");
        });

        it("verifyImageBuffer: rejects disallowed claimed MIME types", () => {
            const check = verifyImageBuffer(validJpegBuffer, "application/pdf");
            expect(check.valid).toBe(false);
            expect(check.error).toContain("Disallowed MIME type");
        });

        it("sanitizeImage: successfully strips metadata and re-encodes authentic images", async () => {
            const sanitized = await sanitizeImage(validJpegBuffer);
            expect(sanitized.buffer).toBeInstanceOf(Buffer);
            expect(sanitized.mimeType).toBe("image/jpeg");
            expect(sanitized.width).toBe(32);
            expect(sanitized.height).toBe(32);
            expect(sanitized.size).toBeGreaterThan(0);
        });

        it("sanitizeImage: resizes square avatars to specified dimension", async () => {
            const largeAvatar = await sharp({
                create: { width: 1024, height: 768, channels: 3, background: { r: 100, g: 150, b: 200 } }
            }).jpeg().toBuffer();

            const sanitized = await sanitizeImage(largeAvatar, {
                maxDimension: 512,
                resizeToSquare: true
            });

            const metadata = await sharp(sanitized.buffer).metadata();
            expect(metadata.width).toBe(512);
            expect(metadata.height).toBe(512);
        });

        it("sanitizeImage: throws on malformed or corrupted raster data", async () => {
            await expect(sanitizeImage(corruptJpegBuffer)).rejects.toThrow();
        });

        it("sanitizeImage: rejects images exceeding pixel count limit (decompression bomb protection)", async () => {
            await expect(sanitizeImage(validJpegBuffer, { maxPixels: 10 })).rejects.toThrow(
                /exceeds maximum allowed limit/
            );
        });

        it("sanitizeImage: neutralizes polyglot payload by stripping trailing script injection", async () => {
            const sanitized = await sanitizeImage(polyglotBuffer);
            expect(sanitized.buffer.toString()).not.toContain("<script>");
        });
    });

    // =========================================================================
    // 2. Endpoint 1: POST /api/complaint/create
    // =========================================================================
    describe("2. POST /api/complaint/create", () => {
        it("accepts complaint with valid JPEG upload <= 5 MiB", async () => {
            const res = await request(app)
                .post("/api/complaint/create")
                .field("title", "Broken Water Main")
                .field("description", "Massive leak flooding sidewalk on Elm St")
                .field("category", "Water")
                .field("priority", "High")
                .attach("img_proof", validJpegBuffer, "proof.jpg");

            expect(res.statusCode).toBe(201);
            expect(res.body.success).toBe(true);
        });

        it("accepts complaint without image proof (optional upload)", async () => {
            const res = await request(app)
                .post("/api/complaint/create")
                .field("title", "Noisy Construction")
                .field("description", "Jackhammers running past midnight")
                .field("category", "Noise")
                .field("priority", "Medium");

            expect(res.statusCode).toBe(201);
            expect(res.body.success).toBe(true);
        });

        it("rejects complaint with oversized image (> 5 MiB)", async () => {
            const res = await request(app)
                .post("/api/complaint/create")
                .field("title", "Pothole on Main")
                .field("description", "Huge pothole damaging tires")
                .field("category", "Roads")
                .field("priority", "Low")
                .attach("img_proof", oversizedBuffer, "huge.jpg");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toContain("5MB");
        });

        it("rejects complaint with disallowed MIME type (PDF disguised as attachment)", async () => {
            const res = await request(app)
                .post("/api/complaint/create")
                .field("title", "Traffic Light Out")
                .field("description", "Intersection dark for two days")
                .field("category", "Electricity")
                .field("priority", "Urgent")
                .attach("img_proof", pdfBuffer, "document.pdf");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toMatch(/Only JPEG, PNG, and WebP|Invalid image/);
        });

        it("rejects complaint with spoofed MIME type (text file with image/jpeg header)", async () => {
            const res = await request(app)
                .post("/api/complaint/create")
                .field("title", "Street Light Flickering")
                .field("description", "Needs bulb replacement")
                .field("category", "Electricity")
                .field("priority", "Low")
                .attach("img_proof", textScriptBuffer, { filename: "fake.jpg", contentType: "image/jpeg" });

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toContain("File content does not match a valid image signature");
        });
    });

    // =========================================================================
    // 3. Endpoint 2: POST /api/complaint/report/resolve
    // =========================================================================
    describe("3. POST /api/complaint/report/resolve", () => {
        it("rejects resolution when image proof is missing (mandatory upload)", async () => {
            const res = await request(app)
                .post("/api/complaint/report/resolve")
                .field("complaintId", "101");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toContain("Image proof is required");
        });

        it("rejects resolution with oversized image (> 5 MiB)", async () => {
            const res = await request(app)
                .post("/api/complaint/report/resolve")
                .field("complaintId", "101")
                .attach("img_proof", oversizedBuffer, "resolve_huge.jpg");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toContain("5MB");
        });

        it("rejects resolution with disallowed MIME type", async () => {
            const res = await request(app)
                .post("/api/complaint/report/resolve")
                .field("complaintId", "101")
                .attach("img_proof", nonImageBinaryBuffer, "exploit.bin");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
        });

        it("accepts resolution with valid PNG proof", async () => {
            // P0K-01: resolution now requires the authenticated user to own the
            // complaint, so this must authenticate as the mocked owner (user_id: 1)
            // rather than relying on the VITEST no-token admin shortcut.
            const res = await request(app)
                .post("/api/complaint/report/resolve")
                .set("Authorization", `Bearer ${resolveOwnerToken}`)
                .field("complaintId", "101")
                .attach("img_proof", validPngBuffer, "fixed.png");

            expect(res.statusCode).toBe(200);
            expect(res.body.success).toBe(true);
        });
    });

    // =========================================================================
    // 4. Endpoint 3: POST /api/chat/messages (or /api/messages)
    // =========================================================================
    describe("4. POST /api/chat/messages (Memory DoS Protection)", () => {
        it("rejects chat message with oversized attachment (> 5 MiB)", async () => {
            const res = await request(app)
                .post("/api/chat/messages")
                .field("conversationId", "1")
                .field("content", "Look at this file")
                .attach("image", oversizedBuffer, "huge_chat.jpg");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toContain("5MB");
        });

        it("rejects chat message with disallowed MIME type", async () => {
            const res = await request(app)
                .post("/api/chat/messages")
                .field("conversationId", "1")
                .field("content", "Check this script")
                .attach("image", textScriptBuffer, "test.sh");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
        });

        it("accepts chat message with valid WebP attachment", async () => {
            const res = await request(app)
                .post("/api/chat/messages")
                .field("conversationId", "1")
                .field("content", "Valid image upload")
                .attach("image", validWebpBuffer, "photo.webp");

            expect(res.statusCode).toBe(201);
            expect(res.body.success).toBe(true);
        });
    });

    // =========================================================================
    // 5. Endpoint 4: POST /api/support/send
    // =========================================================================
    describe("5. POST /api/support/send", () => {
        it("rejects support request with oversized attachment (> 5 MiB)", async () => {
            const res = await request(app)
                .post("/api/support/send")
                .field("name", "Jane Doe")
                .field("email", "jane@example.com")
                .field("subject", "Account Help")
                .field("message", "Cannot access my profile")
                .attach("attachment", oversizedBuffer, "huge_support.jpg");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toContain("5MB");
        });

        it("rejects support request with disallowed MIME type", async () => {
            const res = await request(app)
                .post("/api/support/send")
                .field("name", "Jane Doe")
                .field("email", "jane@example.com")
                .field("subject", "Help")
                .field("message", "See attached file")
                .attach("attachment", pdfBuffer, "doc.pdf");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
        });
    });

    // =========================================================================
    // 6. Endpoint 5: PUT /api/user/edit (Avatar Upload)
    // =========================================================================
    describe("6. PUT /api/user/edit", () => {
        it("rejects avatar update with oversized file (> 5 MiB)", async () => {
            const res = await request(app)
                .put("/api/user/edit")
                .field("name", "Updated Name")
                .attach("avatar", oversizedBuffer, "huge_avatar.jpg");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toContain("5MB");
        });

        it("rejects avatar update with disallowed MIME type", async () => {
            const res = await request(app)
                .put("/api/user/edit")
                .field("name", "Updated Name")
                .attach("avatar", pdfBuffer, "avatar.pdf");

            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
        });

        it("accepts avatar update with valid JPEG and resizes to square", async () => {
            const res = await request(app)
                .put("/api/user/edit")
                .field("name", "New Avatar User")
                .attach("avatar", validJpegBuffer, "avatar.jpg");

            expect(res.statusCode).toBe(200);
            expect(res.body.success).toBe(true);
        });
    });

    // =========================================================================
    // 7. Secure Image Retrieval Endpoints
    // =========================================================================
    describe("7. Image Retrieval Headers (GET /api/post/:id/image and GET /api/user/:id/avatar)", () => {
        it("GET /api/post/:id/image: sets Content-Type, nosniff, and Cache-Control", async () => {
            const res = await request(app).get("/api/post/101/image");

            expect(res.statusCode).toBe(200);
            expect(res.headers["content-type"]).toBe("image/jpeg");
            expect(res.headers["x-content-type-options"]).toBe("nosniff");
            expect(res.headers["cache-control"]).toContain("max-age=");
            expect(Number(res.headers["content-length"])).toBe(validJpegBuffer.length);
        });

        it("GET /api/user/:id/avatar: dynamically detects PNG MIME and sets nosniff", async () => {
            const res = await request(app).get("/api/user/1/avatar");

            expect(res.statusCode).toBe(200);
            expect(res.headers["content-type"]).toBe("image/png");
            expect(res.headers["x-content-type-options"]).toBe("nosniff");
            expect(res.headers["cache-control"]).toContain("max-age=");
            expect(Number(res.headers["content-length"])).toBe(validPngBuffer.length);
        });
    });

    // =========================================================================
    // 8. Database Persistence Gating
    // =========================================================================
    describe("8. Database Persistence Gating", () => {
        it("prevents database insertion when upload validation fails", async () => {
            const querySpy = vi.spyOn(pool, "query");

            const res = await request(app)
                .post("/api/complaint/create")
                .field("title", "Should Never Save")
                .field("description", "Fails upload validation")
                .field("category", "Water")
                .field("priority", "High")
                .attach("img_proof", textScriptBuffer, { filename: "exploit.jpg", contentType: "image/jpeg" });

            expect(res.statusCode).toBe(400);

            // Verify no complaint INSERT was attempted
            const insertCalls = querySpy.mock.calls.filter(call => {
                const sql = typeof call[0] === "string" ? call[0] : (call[0].text || "");
                return sql.includes("INSERT INTO complaint");
            });

            expect(insertCalls.length).toBe(0);
        });
    });
});
