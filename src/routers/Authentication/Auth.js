const express = require('express');
const route = express.Router();
const bcrypt = require('bcrypt');
const crypto = require("crypto");
const jwt = require('jsonwebtoken');
const pool = require('../../db');
const { createUser } = require('../../controllers/User');
const { resetPassword } = require('../../controllers/Auth/ResetPassword');
const { forgotPassword } = require('../../controllers/Auth/ForgotPassword');
const { sendEmail } = require("../../utils/sendgridMailer");
const { rateLimit } = require('express-rate-limit');
const logger = require('../../utils/logger');
const { RedisStore } = require('rate-limit-redis');
const { createClient } = require('redis');

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const createAccessToken = (user) => jwt.sign(
  { user_id: user.user_id, email: user.email, role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: ACCESS_TOKEN_TTL }
);

const createRefreshToken = async (userId, req) => {
  const rawToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, tokenHash, new Date(Date.now() + REFRESH_TOKEN_TTL_MS), req.get('user-agent') || null, req.ip || null]
  );
  return rawToken;
};

//limit 
const rateLimitRedisClient = process.env.REDIS_URL ? createClient({ url: process.env.REDIS_URL }) : null;
if (rateLimitRedisClient) {
  rateLimitRedisClient.on('error', (error) => {
    logger.warn('Authentication rate-limit Redis error', { error: error.message });
  });
  rateLimitRedisClient.connect().catch(() => {});
}

const authLimiterOptions = {
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success: false, message: "Too many login attempts, please try again later." }
};
if (rateLimitRedisClient) {
  authLimiterOptions.store = new RedisStore({
    sendCommand: (...args) => rateLimitRedisClient.sendCommand(args),
  });
}
const authLimiter = process.env.VITEST
  ? (req, res, next) => next()
  : rateLimit(authLimiterOptions);

const mapLoginError = (err) => {
  if (!err) {
    return { status: 500, message: "Unable to process login right now. Please try again later." };
  }

  if (err.code === "ECONNREFUSED" || err.code === "57P01") {
    return { status: 503, message: "Database service is temporarily unavailable. Please try again shortly." };
  }

  if (err.code === "22P02") {
    return { status: 400, message: "Invalid login payload." };
  }

  if (err.code === "3D000") {
    return { status: 500, message: "Database is not configured correctly." };
  }

  if (err.code === "28P01") {
    return { status: 500, message: "Database credentials are invalid." };
  }

  if (typeof err.message === "string") {
    if (err.message.includes("secretOrPrivateKey")) {
      return { status: 500, message: "Authentication service is not configured (missing JWT secret)." };
    }

    if (err.message.includes("data and hash arguments required")) {
      return { status: 401, message: "This account uses social login. Please continue with Google." };
    }
  }

  return { status: 500, message: "Unable to process login right now. Please try again later." };
};

// Login
route.post('/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password required' });
    }

    const result = await pool.query(
      `SELECT user_id, name, email, role, password, istrackerverified, is_blocked,
       (CASE WHEN avatar IS NOT NULL THEN encode(avatar, 'base64') ELSE NULL END) AS avatar 
       FROM users WHERE email = $1`,
      [email]
    );

    const user = result.rows[0];
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.password) {
      return res.status(401).json({
        success: false,
        message: 'This account uses social login. Please continue with Google.'
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (user.is_blocked === true) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been blocked. Please contact support.'
      });
    }

    if (user.istrackerverified === false) {
      return res.status(403).json({
        success: false,
        message: 'Please verify your email address before logging in. Check your inbox for the verification link.'
      });
    }

    const token = createAccessToken(user);
    const refreshToken = await createRefreshToken(user.user_id, req);


    const userWithoutPassword = { ...user };
    delete userWithoutPassword.password;

    res.status(200).json({
      success: true,
      token,
      refreshToken,
      user: userWithoutPassword
    });

  } catch (err) {
    const mapped = mapLoginError(err);
    res.status(mapped.status).json({
      success: false,
      message: mapped.message,
      error: mapped.message,
    });
  }
});

// Rotate a refresh token and issue a short-lived access token.
route.post('/refresh', authLimiter, async (req, res) => {
  const rawToken = req.body?.refreshToken;
  if (!rawToken || typeof rawToken !== 'string') {
    return res.status(400).json({ success: false, message: 'Refresh token is required' });
  }

  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT rt.token_id, rt.user_id, u.email, u.role, u.is_blocked
       FROM refresh_tokens rt JOIN users u ON u.user_id = rt.user_id
       WHERE rt.token_hash = $1 AND rt.revoked_at IS NULL AND rt.expires_at > NOW()
       FOR UPDATE`,
      [tokenHash]
    );
    if (result.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
    }

    const user = result.rows[0];
    if (user.is_blocked === true) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: 'Your account has been blocked. Please contact support.' });
    }
    const newRawToken = crypto.randomBytes(48).toString('hex');
    const newHash = crypto.createHash('sha256').update(newRawToken).digest('hex');
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_hash = $1 WHERE token_id = $2`,
      [newHash, user.token_id]
    );
    await client.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.user_id, newHash, new Date(Date.now() + REFRESH_TOKEN_TTL_MS), req.get('user-agent') || null, req.ip || null]
    );
    await client.query('COMMIT');
    return res.json({ success: true, token: createAccessToken(user), refreshToken: newRawToken });
  } catch (err) {
    await client.query('ROLLBACK');
    return res.status(500).json({ success: false, message: 'Unable to refresh session' });
  } finally {
    client.release();
  }
});

route.post('/logout', async (req, res) => {
  const rawToken = req.body?.refreshToken;
  if (rawToken && typeof rawToken === 'string') {
    const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
    await pool.query('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL', [hash]);
  }
  return res.json({ success: true, message: 'Logged out successfully' });
});



// Register new user
route.post('/register', authLimiter, async (req, res) => {
  try {
    let { name, email, password, accountType, orgType, orgDescription } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Name, email and password are required"
      });
    }


    name = name.trim();
    email = email.trim().toLowerCase();


    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Invalid email format"
      });
    }


    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters"
      });
    }

    const isOrganization = accountType === 'organization';
    if (accountType && !['user', 'organization'].includes(accountType)) {
      return res.status(400).json({ success: false, message: "Invalid account type" });
    }
    if (isOrganization && (!orgType || !orgDescription)) {
      return res.status(400).json({
        success: false,
        message: "Organization type and description are required"
      });
    }

    const verificationToken = crypto.randomBytes(32).toString("hex");
    const user = await createUser(email, password, name, verificationToken, {
      accountType,
      orgType: typeof orgType === 'string' ? orgType.trim() : null,
      orgDescription: typeof orgDescription === 'string' ? orgDescription.trim() : null,
    });

    const baseUrl = process.env.FRONTEND_URL;
    const verificationLink = `${baseUrl}login?verified=true&token=${verificationToken}`;

    if (!process.env.SENDGRID_API_KEY) {
      return res.status(500).json({
        success: false,
        message: "Email service is not configured. Please contact support."
      });
    }

    try {
      await sendEmail({
        to: email,
        subject: "Welcome to ResolveNow - Verify your Email",
        html: `
            <h2>Welcome to ResolveNow, ${name}!</h2>
            <p>Please click the link below to verify your email address and activate your account:</p>
            <a href="${verificationLink}" style="display: inline-block; padding: 10px 20px; background-color: #0EA5E9; color: white; text-decoration: none; border-radius: 5px;">Verify Email</a>
            <br/><br/>
            <p>Or copy this link: ${verificationLink}</p>
        `
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: "Could not send verification email. " + (err.message || "Please check server logs.")
      });
    }

    return res.status(201).json({
      success: true,
      message: isOrganization
        ? "Organization application submitted. Verify your email; an administrator must approve the organization before it can receive complaints."
        : "User registered successfully. Please check your email to verify your account.",
      user
    });

  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "Email already exists"
      });
    }

    if (err.message === "Email already registered") {
      return res.status(409).json({
        success: false,
        message: err.message
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to complete registration right now. Please try again later."
    });
  }
});

//forgot passord
route.post("/forgotpassword", authLimiter, async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }

    await forgotPassword(email.trim().toLowerCase());

    res.json({
      success: true,
      message: "If your email is registered, a password reset link has been sent."
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: "An error occurred while processing your request. Please try again later."
    });
  }
});

// Verify Email for login
route.get("/verify-email/:token", async (req, res) => {
  try {
    const { token } = req.params;

    const result = await pool.query(
      "SELECT user_id FROM users WHERE email_verification_token = $1",
      [token]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ success: false, message: "Invalid or expired verification token." });
    }

    await pool.query(
      "UPDATE users SET istrackerverified = TRUE, email_verification_token = NULL WHERE user_id = $1",
      [result.rows[0].user_id]
    );

    res.status(200).json({ success: true, message: "Email verified successfully! You can now log in." });
  } catch (error) {
    res.status(500).json({ success: false, message: "Unable to verify email right now. Please try again later." });
  }
});

// Resend Verification email
route.post("/resend-verification", authLimiter, async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required." });
    }

    const result = await pool.query(
      "SELECT user_id, istrackerverified FROM users WHERE email = $1",
      [email.trim().toLowerCase()]
    );


    if (result.rows.length === 0 || result.rows[0].istrackerverified === true) {
      return res.status(200).json({
        success: true,
        message: "If your email is registered and unverified, a new verification link has been sent."
      });
    }


    const newToken = crypto.randomBytes(32).toString("hex");
    await pool.query(
      "UPDATE users SET email_verification_token = $1 WHERE user_id = $2",
      [newToken, result.rows[0].user_id]
    );

    if (!process.env.SENDGRID_API_KEY) {
      return res.status(500).json({ success: false, message: "Email service is not configured." });
    }

    const baseUrl = process.env.FRONTEND_URL;
    const verifyUrl = `${baseUrl}/login?verified=true&token=${newToken}`;
    try {
      await sendEmail({
        to: email,
        subject: "Verify your ResolveNow account",
        html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                        <h2 style="color: #4F46E5;">Verify Your Email</h2>
                        <p>You requested a new verification link. Click the button below to verify your account:</p>
                        <a href="${verifyUrl}"
                            style="display:inline-block; background:#4F46E5; color:#fff; padding:12px 24px;
                                   border-radius:8px; text-decoration:none; font-weight:bold; margin: 16px 0;">
                            Verify Email
                        </a>
                        <p style="color: #666; font-size: 13px;">This link expires in 24 hours. If you did not request this, ignore this email.</p>
                    </div>
                `,
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: "Could not resend email. " + (err.message || "Please check server logs.")
      });
    }

    res.status(200).json({
      success: true,
      message: "If your email is registered and unverified, a new verification link has been sent."
    });
  } catch (error) {
    res.status(500).json({ success: false, message: "Unable to resend verification email right now. Please try again later." });
  }
});




//resetpassword
route.post("/resetpassword", async (req, res) => {
  const ok = await resetPassword(
    req.body.token,
    req.body.newPassword
  );

  if (!ok) return res.status(400).json({ error: "Invalid token" });
  res.json({ success: true });
});


const { OAuth2Client } = require('google-auth-library');
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// Test Email Route
route.get("/test-email", async (req, res) => {
  try {
    if (!process.env.SENDGRID_API_KEY) {
      return res.status(500).json({ success: false, message: "SENDGRID_API_KEY not set" });
    }
    await sendEmail({
      to: "adityasigdel8@gmail.com",
      subject: "ResolveNow - SendGrid API Test",
      html: "<strong>If you are reading this, SendGrid is working!</strong>"
    });
    res.json({ success: true, message: "Test email sent via SendGrid API" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});


// Google Login
route.post('/google', async (req, res) => {
  try {
    const { token: googleToken } = req.body;

    if (!googleToken) {
      return res.status(400).json({ message: 'Google token is required' });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: googleToken,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const payload = ticket.getPayload();
    const {
      sub: google_id,
      email,
      name,
      picture: avatar,
      email_verified,
    } = payload;

    if (!email_verified) {
      return res.status(403).json({
        success: false,
        message: 'Google account email is not verified.'
      });
    }


    let result = await pool.query(
      `SELECT user_id, name, email, role, is_blocked,
       (CASE WHEN avatar IS NOT NULL THEN encode(avatar, 'base64') ELSE NULL END) AS avatar 
       FROM users WHERE google_id = $1`,
      [google_id]
    );

    let user = result.rows[0];

    if (user) {
      await pool.query(
        `UPDATE users
         SET name = COALESCE(NULLIF($1, ''), name),
             avatar = COALESCE(NULLIF($2, ''), avatar),
             istrackerverified = TRUE
         WHERE user_id = $3`,
        [name?.trim(), avatar?.trim(), user.user_id]
      );
      user.name = name?.trim() || user.name;
    }


    if (!user) {
      result = await pool.query(
        `SELECT user_id, name, email, role, google_id, is_blocked,
         (CASE WHEN avatar IS NOT NULL THEN encode(avatar, 'base64') ELSE NULL END) AS avatar 
         FROM users WHERE email = $1`,
        [email]
      );
      user = result.rows[0];

      if (user) {

        await pool.query(
          `UPDATE users
           SET google_id = $1, auth_provider = $2,
               name = COALESCE(NULLIF($3, ''), name),
               avatar = COALESCE(NULLIF($4, ''), avatar),
               istrackerverified = TRUE
           WHERE user_id = $5`,
          [google_id, 'google', name?.trim(), avatar?.trim(), user.user_id]
        );
        user.name = name?.trim() || user.name;
      } else {

        const newUserResult = await pool.query(
          `INSERT INTO users (name, email, google_id, avatar, role, auth_provider, istrackerverified) 
           VALUES ($1, $2, $3, $4, $5, $6, TRUE) 
           RETURNING user_id, name, email, role,
           (CASE WHEN avatar IS NOT NULL THEN encode(avatar, 'base64') ELSE NULL END) AS avatar`,
          [name, email, google_id, avatar, 'user', 'google']
        );
        user = newUserResult.rows[0];
      }
    }

    if (user.is_blocked === true) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been blocked. Please contact support.'
      });
    }


    const token = createAccessToken(user);
    const refreshToken = await createRefreshToken(user.user_id, req);

    res.status(200).json({
      success: true,
      token,
      refreshToken,
      user
    });

  } catch (err) {
    logger.error('Google authentication error', err, {
      code: err.code,
      name: err.name,
      body: req.body ? { token: req.body.token ? '[REDACTED]' : undefined } : {}
    });

    // Check for specific error conditions
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(500).json({
        success: false,
        message: 'Server configuration error: Google Client ID not set. Please contact support.'
      });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: 'Server configuration error: JWT secret not configured. Please contact support.'
      });
    }

    if (err.message && err.message.includes('Invalid audience')) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Google token. Please ensure you are using the correct application.'
      });
    }

    if (err.message && err.message.includes('Token used too late')) {
      return res.status(401).json({
        success: false,
        message: 'Google token has expired. Please try logging in again.'
      });
    }

    if (err.message && err.message.includes('Cannot read properties')) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or malformed Google token received.'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Google authentication failed. Please try again later.',
      ...(process.env.NODE_ENV === 'development' && { error: err.message })
    });
  }
});

module.exports = route;
