const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

const app = express();
app.use('/api', require('../../src/routers/complaint.routes'));

const tokenFor = (userId, role = 'user') => jwt.sign(
  { user_id: userId, role, email: `${userId}@example.com` },
  process.env.JWT_SECRET || 'test-secret',
  { expiresIn: '1h' }
);

describe('complaint object-level authorization', () => {
  it('rejects a user attempting to list another user\'s complaints', async () => {
    const response = await request(app)
      .get('/api/user/42')
      .set('Authorization', `Bearer ${tokenFor(7, 'user')}`);

    expect(response.statusCode).toBe(403);
    expect(response.body.success).toBe(false);
  });

  it('allows administrators to inspect another user\'s complaints', async () => {
    const response = await request(app)
      .get('/api/user/42?page=1&limit=10')
      .set('Authorization', `Bearer ${tokenFor(1, 'admin')}`);

    expect([200, 500]).toContain(response.statusCode);
    expect(response.statusCode).not.toBe(403);
  });

  it('rejects invalid pagination limits', async () => {
    const response = await request(app)
      .get('/api/user/7?page=1&limit=1000')
      .set('Authorization', `Bearer ${tokenFor(7, 'user')}`);

    expect(response.statusCode).toBe(400);
  });
});
