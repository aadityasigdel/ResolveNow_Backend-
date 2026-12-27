
process.env.VITEST = 'true';
process.env.JWT_SECRET = 'test-secret';
process.env.PORT = '3001';
process.env.DB_USER = 'test';
process.env.DB_HOST = 'localhost';
process.env.DB_NAME = 'test';
process.env.DB_PASSWORD = 'test';
process.env.DB_PORT = '5432';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.SENDGRID_API_KEY = 'SG.test_key';

// Keep route tests deterministic; password hashing is covered by the
// authentication implementation and should not slow the API unit suite.
vi.mock('bcrypt', () => ({
    hash: vi.fn(async () => 'test-password-hash'),
    hashSync: vi.fn(() => 'test-password-hash'),
    compare: vi.fn(async () => true),
}));



//  rate limit
vi.mock('express-rate-limit', () => ({
    rateLimit: () => (req, res, next) => next(),
    default: () => (req, res, next) => next(),
}));

//  SendGrid
vi.mock('../src/utils/sendgridMailer', () => ({
    sendEmail: vi.fn(() => Promise.resolve({ success: true })),
}));

// Keep endpoint tests deterministic and independent of external Cloudinary
// credentials/network access. Upload-security tests still validate the actual
// MIME detection and image sanitization middleware before this boundary.
vi.mock('../src/utils/cloudinary', () => ({
    uploadImageBuffer: vi.fn(() => Promise.resolve('https://res.cloudinary.com/test/image/upload/mock-proof.jpg')),
    extractImageUrl: vi.fn((value) => {
        const text = Buffer.isBuffer(value) ? value.toString('utf8') : value;
        return typeof text === 'string' && /^https?:\/\//.test(text) ? text : null;
    }),
}));

//  nodemailer
vi.mock('nodemailer', () => ({
    createTransport: vi.fn(() => ({
        sendMail: vi.fn(() => Promise.resolve({ messageId: 'test-id' })),
    })),
}));

//  socket.io
vi.mock('socket.io', () => ({
    Server: vi.fn(() => ({
        on: vi.fn(),
        to: vi.fn().mockReturnThis(),
        emit: vi.fn(),
    })),
}));
