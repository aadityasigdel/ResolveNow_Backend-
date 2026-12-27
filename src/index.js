require('dotenv').config();
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const { Server } = require("socket.io");
const { createAdapter } = require('@socket.io/redis-adapter');
const { createClient } = require('redis');
const jwt = require("jsonwebtoken");
const pool = require("./db");
const { observability, getMetrics } = require('./middleware/observability');
const { connectRedis } = require('./utils/redisClient');

const apiRoutes = require('./routers/RoutePath.js');
const authRoutes = require('./routers/Authentication/Auth.js');
const adminRoutes = require('./routers/Admin/AdminManagement.js')
const orgRoutes = require("./routers/Organization/OrgManagement.js")



const app = express();
app.set('trust proxy', 1); 
const server = http.createServer(app);

const parseAllowedOrigins = () => {
  const configured = (process.env.FRONTEND_URL || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const defaults = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ];

  return [...new Set([...configured, ...defaults])];
};

const allowedOrigins = parseAllowedOrigins();

//Socket.IO connecion 
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"]
  }
});


app.set("io", io);

// Authenticate every realtime connection before registering event handlers.
// Clients may send the token as auth.token or as a Bearer authorization header.
if (typeof io.use === "function") {
  io.use((socket, next) => {
    const authToken = socket.handshake?.auth?.token;
    const header = socket.handshake?.headers?.authorization;
    const token = authToken || (header && header.startsWith("Bearer ") ? header.slice(7) : null);

    if (!token || !process.env.JWT_SECRET) {
      return next(new Error("Authentication required"));
    }

    try {
      socket.user = jwt.verify(token, process.env.JWT_SECRET);
      return next();
    } catch {
      return next(new Error("Invalid authentication token"));
    }
  });
}

io.on("connection", (socket) => {
  const userId = Number(socket.user?.user_id || socket.user?.id);
  const role = socket.user?.role;

  socket.on("join", (userId) => {
    if (Number(userId) === Number(socket.user?.user_id || socket.user?.id)) {
      socket.join(`user_${userId}`);
    }
  });

  socket.on("join-conversation", (conversationId) => {
    pool.query(
      `SELECT conversation_id FROM conversations
       WHERE conversation_id = $1 AND (user1_id = $2 OR user2_id = $2)`,
      [conversationId, userId]
    ).then((result) => {
      if (result.rowCount > 0) socket.join(`conversation_${conversationId}`);
    }).catch(() => {});
  });

  socket.on("join-complaint", (complaintId) => {
    pool.query(
      `SELECT complaint_id FROM complaint
       WHERE complaint_id = $1
       AND (user_id = $2 OR current_assignee_id = $2 OR $3 = 'admin')`,
      [complaintId, userId, role]
    ).then((result) => {
      if (result.rowCount > 0) socket.join(`complaint_${complaintId}`);
    }).catch(() => {});
  });

 
  socket.on("send-message", (message) => {
    if (!message || !Number.isInteger(Number(message.conversationId))) return;
    const room = `conversation_${message.conversationId}`;
    pool.query(
      `SELECT conversation_id FROM conversations
       WHERE conversation_id = $1 AND (user1_id = $2 OR user2_id = $2)`,
      [message.conversationId, userId]
    ).then((result) => {
      if (result.rowCount === 0) return;
      const event = { ...message, senderId: userId };
      io.to(room).emit("new-message", event);
      if (message.receiverId) io.to(`user_${message.receiverId}`).emit("new-message", event);
    }).catch(() => {});
  });



  socket.on("disconnect", () => {
  });
});

app.use(helmet({
  crossOriginResourcePolicy: false,
}));
app.use(compression());
app.use(observability);
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('Origin is not allowed by CORS'));
  },
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

const { ApiError } = require("./utils/ApiError");

const { startHighUrgencyReminders } = require('./utils/cronJobs.js');

app.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    status: 'ok',
    service: 'resolvenow-api',
    timestamp: new Date().toISOString(),
  });
});

app.get('/docs/openapi.yaml', (req, res) => {
  res.type('text/yaml').send(fs.readFileSync(path.join(__dirname, '..', 'docs', 'openapi.yaml'), 'utf8'));
});

app.get('/metrics', (req, res) => {
  res.json({ success: true, metrics: getMetrics() });
});

app.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    const redis = await connectRedis();
    return res.status(200).json({
      success: true,
      status: 'ready',
      dependencies: { postgres: 'ready', redis: redis ? 'ready' : 'optional_unavailable' },
    });
  } catch (error) {
    return res.status(503).json({ success: false, status: 'not_ready' });
  }
});

// Routes
app.use('/api', apiRoutes);
app.use('/auth', authRoutes);
app.use('/admin', adminRoutes);
app.use('/org', orgRoutes)

startHighUrgencyReminders();



app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  
  if (err instanceof ApiError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errors: err.errors,
      statusCode: err.statusCode
    });
  }

  return res.status(500).json({
    success: false,
    message: "An internal server error occurred",
    statusCode: 500
  });
});


const PORT = process.env.PORT || 3000;

const startServer = async () => {
  if (process.env.REDIS_URL) {
    try {
      const pubClient = createClient({ url: process.env.REDIS_URL });
      const subClient = pubClient.duplicate();
      const handleRedisError = (error) => {
        console.warn('Socket.IO Redis adapter error:', error.message);
      };
      pubClient.on('error', handleRedisError);
      subClient.on('error', handleRedisError);
      await Promise.all([pubClient.connect(), subClient.connect()]);
      io.adapter(createAdapter(pubClient, subClient));
      console.log('Socket.IO Redis adapter enabled');
    } catch (error) {
      console.warn('Socket.IO Redis adapter unavailable; using local adapter:', error.message);
    }
  }

  server.listen(PORT, () => {
    console.log(`ResolveNow API listening on port ${PORT}`);
  });
};

startServer();
