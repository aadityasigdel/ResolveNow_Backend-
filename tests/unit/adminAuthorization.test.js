const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../../src/db');
const requireAdmin = require('../../src/middleware/AdminMiddleware');

// Setup dedicated express app with admin routes
const app = express();
app.use(express.json());
app.use('/admin', require('../../src/routers/Admin/AdminManagement.js'));

const JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

// Helper to generate signed test tokens
const generateToken = (payload) => jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });

const mockComplaintData = {
    complaint_id: 42,
    user_id: 10,
    title: 'Severe Water Leakage',
    description: 'Main pipe burst causing street flooding',
    category: 'Water',
    priority: 'High',
    status: 'Posted',
    user_name: 'John Citizen',
    user_email: 'john.citizen@example.com',
    contact_number: '+977-9800000000',
    org_type: null,
    org_description: null,
    img_proof_base64: null,
};

describe('SEC-12: Backend Admin Complaint Detail Authorization Tests', () => {

    beforeEach(() => {
        pool.query = vi.fn().mockResolvedValue({
            rows: [mockComplaintData],
            rowCount: 1,
        });
    });

    describe('1. Direct requireAdmin Middleware Unit Tests', () => {
        it('should reject request when req.user is missing (Guest)', () => {
            const req = {};
            const res = {
                status: vi.fn().mockReturnThis(),
                json: vi.fn(),
            };
            const next = vi.fn();

            requireAdmin(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Admin only' });
            expect(next).not.toHaveBeenCalled();
        });

        it('should reject request when user role is citizen', () => {
            const req = { user: { user_id: 2, role: 'citizen', email: 'citizen@test.com' } };
            const res = {
                status: vi.fn().mockReturnThis(),
                json: vi.fn(),
            };
            const next = vi.fn();

            requireAdmin(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Admin only' });
            expect(next).not.toHaveBeenCalled();
        });

        it('should reject request when user role is organization', () => {
            const req = { user: { user_id: 3, role: 'organization', email: 'org@test.com' } };
            const res = {
                status: vi.fn().mockReturnThis(),
                json: vi.fn(),
            };
            const next = vi.fn();

            requireAdmin(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Admin only' });
            expect(next).not.toHaveBeenCalled();
        });

        it('should allow request when user role is admin', () => {
            const req = { user: { user_id: 1, role: 'admin', email: 'admin@test.com' } };
            const res = {
                status: vi.fn().mockReturnThis(),
                json: vi.fn(),
            };
            const next = vi.fn();

            requireAdmin(req, res, next);

            expect(next).toHaveBeenCalled();
            expect(res.status).not.toHaveBeenCalled();
        });
    });

    describe('2. HTTP End-to-End Tests for GET /admin/complaints/:id (SEC-12)', () => {
        it('should reject unauthenticated guest request with 401 Unauthorized', async () => {
            const res = await request(app)
                .get('/admin/complaints/42')
                .set('x-test-guest', 'true');

            expect(res.statusCode).toBe(401);
            expect(res.body.complaint).toBeUndefined();
            expect(res.body.user_email).toBeUndefined();
            expect(res.body.contact_number).toBeUndefined();
        });

        it('should reject citizen request with 403 Forbidden and NOT expose PII', async () => {
            const citizenToken = generateToken({ user_id: 2, role: 'citizen', email: 'citizen@test.com' });

            const res = await request(app)
                .get('/admin/complaints/42')
                .set('Authorization', `Bearer ${citizenToken}`);

            expect(res.statusCode).toBe(403);
            expect(res.body.success).toBe(false);
            expect(res.body.message).toBe('Admin only');
            // Strict assertion: Zero complaint or PII data disclosure
            expect(res.body.complaint).toBeUndefined();
            expect(res.body.user_email).toBeUndefined();
            expect(res.body.contact_number).toBeUndefined();
        });

        it('should reject organization request with 403 Forbidden and NOT expose PII', async () => {
            const orgToken = generateToken({ user_id: 3, role: 'organization', email: 'org@test.com' });

            const res = await request(app)
                .get('/admin/complaints/42')
                .set('Authorization', `Bearer ${orgToken}`);

            expect(res.statusCode).toBe(403);
            expect(res.body.success).toBe(false);
            expect(res.body.message).toBe('Admin only');
            expect(res.body.complaint).toBeUndefined();
            expect(res.body.user_email).toBeUndefined();
            expect(res.body.contact_number).toBeUndefined();
        });

        it('should allow administrator request with 200 OK and return complaint details', async () => {
            const adminToken = generateToken({ user_id: 1, role: 'admin', email: 'admin@test.com' });

            const res = await request(app)
                .get('/admin/complaints/42')
                .set('Authorization', `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.complaint).toBeDefined();
            expect(res.body.complaint.complaint_id).toBe(42);
            expect(res.body.complaint.title).toBe('Severe Water Leakage');
            expect(res.body.complaint.user_email).toBe('john.citizen@example.com');
        });
    });

    describe('3. Adjacent Complaint Endpoint Authorization Checks', () => {
        it('PUT /admin/complaints/:id should reject citizen tokens with 403 Forbidden', async () => {
            const citizenToken = generateToken({ user_id: 2, role: 'citizen', email: 'citizen@test.com' });

            const res = await request(app)
                .put('/admin/complaints/42')
                .set('Authorization', `Bearer ${citizenToken}`)
                .send({ title: 'Unauthorized Modification' });

            expect(res.statusCode).toBe(403);
            expect(res.body.message).toBe('Admin only');
        });

        it('DELETE /admin/complaints/:id should reject citizen tokens with 403 Forbidden', async () => {
            const citizenToken = generateToken({ user_id: 2, role: 'citizen', email: 'citizen@test.com' });

            const res = await request(app)
                .delete('/admin/complaints/42')
                .set('Authorization', `Bearer ${citizenToken}`);

            expect(res.statusCode).toBe(403);
            expect(res.body.message).toBe('Admin only');
        });
    });
});
