# ResolveNow

## 1. Project Overview
ResolveNow is a web-based system developed for complaint management tasks  such as the reporting, tracking, and resolution of complaints. The platform provides features such as user authentication, complaint submission, real-time status tracking, notification, map visualization, and admin management.

## 2. Project Objective
The main objective of this project is to develop an efficient and transparent complaint management system. The system aims to improve communication between users and responsible organizations, ensure accountability in complaint handling, and enhance overall user experience through a responsive and user-friendly interface.

## 3. System Features
The system provides the following key functionalities:

User registration with email verification
User login and authentication
Complaint submission with complaint details and image.
Complaint status  tracking.
Organizational complaint handling
User profile management
Notification and alert system for system events
Community engagement features
Real-time messaging between users and organizations
Administrative dashboard for system monitoring and control
report generation and export as PDF.
User session management.

## 4. Technologies Used
### 4.1 Frontend Technologies
React
JavaScript
Vite
Tailwind CSS
Redux Toolkit
React Router
Google Maps API

### 4.2 Backend Technologies
Node.js
Express.js
Socket.IO
JSON Web Tokens for authentication
Multer

### 4.3 Database
PostgreSQL
4.4 Deployment Platforms
Frontend: Netlify
Backend: Render
Database: Render

## 6. System Requirements
### 5.1 Hardware Requirements
Computer, laptop, or smartphone
Stable internet connection

### 5.2 Software Requirements
Web browser
Node.js
npm
PostgreSQL database server

## 7. Installation and Setup
The installation guide for the system is given below:

### 6.1 Step 1: Clone the Repository
git clone https://github.com/aadityasigdel/ResolveNow_Backend-

### 6.2 Step 2: Setup and Run the Backend
Open terminal window: cd ResolveNow_Backend npm install npm run dev

### 6.3 Step 3: Configure Environment Variables
Create .env files for both frontend and backend components and include the following variables.

## 8. Database structure

```text
CREATE TYPE user_role AS ENUM ('user', 'admin', 'organization');

CREATE TYPE priority_enum AS ENUM ('Low', 'Medium', 'High');

CREATE TYPE complaint_status_enum AS ENUM ('Posted', 'Pending', 'Resolved', 'Declined');

CREATE TYPE complaint_flag_status_enum AS ENUM ('open', 'reviewing', 'confirmed', 'dismissed');

CREATE TYPE friend_status AS ENUM ('pending', 'accepted', 'rejected');

CREATE TYPE notification_type_enum AS ENUM ('NEW_COMPLAINT', 'STATUS_UPDATE', 'NEW_MESSAGE', 'REPORT_UPDATE');

CREATE TYPE timeframe_enum AS ENUM ('daily', 'weekly', 'monthly', 'yearly');

CREATE TYPE report_status_enum AS ENUM ('Pending', 'Noticed', 'Resolved', 'Declined');


CREATE TABLE users (
    user_id INTEGER PRIMARY KEY DEFAULT nextval('users_user_id_seq'),
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL,
    password VARCHAR(255),
    role user_role NOT NULL,
    contact_number VARCHAR(20),
    address VARCHAR(255),
    org_type VARCHAR(50),
    org_description TEXT,
    bio TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE,
    is_blocked BOOLEAN DEFAULT FALSE,
    avatar BYTEA,
    google_id VARCHAR(255),
    auth_provider VARCHAR(50) DEFAULT 'local',
    istrackerverified BOOLEAN DEFAULT TRUE,
    email_verification_token VARCHAR(255)
);


CREATE TABLE report_definition (
    report_type_id INTEGER PRIMARY KEY DEFAULT nextval('report_definition_report_type_id_seq'),
    name VARCHAR(255) NOT NULL,
    description TEXT,
    created_by INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE conversations (
    conversation_id INTEGER PRIMARY KEY DEFAULT nextval('conversations_conversation_id_seq'),
    user1_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    user2_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE complaint (
    complaint_id INTEGER PRIMARY KEY DEFAULT nextval('complaint_complaint_id_seq'),
    user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(100),
    priority priority_enum DEFAULT 'Medium',
    status complaint_status_enum DEFAULT 'Posted',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    address VARCHAR(255),
    img_proof BYTEA,
    submission_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    resolution_date TIMESTAMP,
    moderation_status VARCHAR(50) DEFAULT 'normal',
    moderated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
    moderated_at TIMESTAMP,
    moderation_notes TEXT,
    flag_count INTEGER DEFAULT 0,
    last_flagged_at TIMESTAMP
);


CREATE TABLE complaint_report (
    report_id INTEGER PRIMARY KEY DEFAULT nextval('complaint_report_report_id_seq'),
    complaint_id INTEGER REFERENCES complaint(complaint_id) ON DELETE CASCADE,
    organization_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    reported_by INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    report_status report_status_enum,
    decline_reason TEXT,
    img_proof BYTEA,
    reason_code VARCHAR(100),
    reason_text TEXT,
    severity_score INTEGER DEFAULT 0,
    status VARCHAR(50) DEFAULT 'open',
    resolution_note TEXT,
    moderated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
    moderated_at TIMESTAMP
);


CREATE TABLE complaint_flag (
    flag_id BIGINT PRIMARY KEY DEFAULT nextval('complaint_flag_flag_id_seq'),
    complaint_id BIGINT REFERENCES complaint(complaint_id) ON DELETE CASCADE,
    flagger_user_id BIGINT REFERENCES users(user_id) ON DELETE CASCADE,
    reason_code VARCHAR(100) NOT NULL,
    reason_text TEXT,
    severity_score SMALLINT DEFAULT 1,
    status complaint_flag_status_enum DEFAULT 'open',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    resolved_by BIGINT REFERENCES users(user_id) ON DELETE SET NULL,
    resolution_note TEXT,
    moderated_by INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
    moderated_at TIMESTAMP
);


CREATE TABLE user_friend (
    id INTEGER PRIMARY KEY DEFAULT nextval('user_friend_id_seq'),
    sender_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    receiver_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    status friend_status,
    created_at TIMESTAMP DEFAULT NOW()
);


CREATE TABLE vote (
    vote_id INTEGER PRIMARY KEY DEFAULT nextval('vote_vote_id_seq'),
    complaint_id INTEGER REFERENCES complaint(complaint_id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE feedback (
    feedback_id INTEGER PRIMARY KEY DEFAULT nextval('feedback_feedback_id_seq'),
    user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    complaint_id INTEGER REFERENCES complaint(complaint_id) ON DELETE CASCADE,
    rating INTEGER,
    comment TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE notification (
    notification_id INTEGER PRIMARY KEY DEFAULT nextval('notification_notification_id_seq'),
    user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    complaint_id INTEGER REFERENCES complaint(complaint_id) ON DELETE CASCADE,
    type VARCHAR(50),
    message TEXT,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE messages (
    message_id INTEGER PRIMARY KEY DEFAULT nextval('messages_message_id_seq'),
    conversation_id INTEGER REFERENCES conversations(conversation_id) ON DELETE CASCADE,
    sender_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    message_type VARCHAR(20),
    content TEXT,
    image_data BYTEA,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE password_reset (
    user_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    token TEXT,
    expires TIMESTAMP
);


CREATE TABLE report_snapshot (
    snapshot_id INTEGER PRIMARY KEY DEFAULT nextval('report_snapshot_snapshot_id_seq'),
    report_type_id INTEGER REFERENCES report_definition(report_type_id) ON DELETE CASCADE,
    organization_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    generated_by INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    snapshot_data JSON,
    timeframe timeframe_enum,
    period_start TIMESTAMP,
    period_end TIMESTAMP
);


CREATE TABLE admin_log (
    log_id INTEGER PRIMARY KEY DEFAULT nextval('admin_log_log_id_seq'),
    admin_id INTEGER REFERENCES users(user_id) ON DELETE CASCADE,
    action VARCHAR(255),
    details TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

## 9.env configuration:

DB_HOST=
DB_NAME=
DB_USER=
DB_PASSWORD=
DB_PORT=
Authentication secret:

JWT_SECRET=
Application URL:

FRONTEND_URL=
Google integration:

GOOGLE_CLIENT_ID=
VITE_GOOGLE_CLIENT_ID=
VITE_GOOGLE_MAPS_KEY=
Email service configuration:

SENDGRID_API_KEY=

## 10. Live Project
Add the live project links here:

Frontend URL:https://resolvenowfyp.netlify.app/
System Architecture Overview
The system follows a client-server architecture allowing the frontend to communicate with the backend through API

The frontend handles the user interaction.
The backend handles business logic and authentication.
The database stores the user data.

## 11. Project Structure
```text
ResolveNowBackend/
|
|-- Src/          
    |-- controllers/  
    |-- middleware/   
    |-- routers/ 
    |-- utils/           
    `-- README.md
   ```
## 12. Screenshots
Screenshot for the system are given below: https://collection.cloudinary.com/diiqum0zv/aa43d1459e6831d33c50e8c3ce6a993e

## 13. Future Enhancements
The following improvements can be considered for future development:

Development of mobile application
Enhanced security features such as two factor authentication.
AI-based complaint classification and prioritization
Advanced reporting capabilites.

## 14. Authors
Student Name: Aaditya Sigdel
Program: BSc (Hons) Computing
Institution: Itahari International College

## Backend engineering highlights

ResolveNow includes production-oriented backend workflows designed to demonstrate practical API engineering:

- JWT authentication with short-lived access tokens and rotating, revocable refresh tokens.
- Role-based and object-level authorization for citizens, organizations, and administrators.
- Transactional complaint lifecycle transitions with row locking and immutable status history.
- Transactional complaint assignment with active-assignment constraints and notifications.
- Authenticated Socket.IO connections with authorized user, conversation, and complaint rooms.
- MIME/signature validation and image sanitization for uploaded evidence.
- Paginated complaint APIs with bounded page sizes and filtering support.
- Notification outbox processing with `SKIP LOCKED`, retries, failure tracking, and idempotent processing.
- Health and readiness probes at `/health` and `/ready` for deployment monitoring.

## Database migrations

Run the SQL files in `migrations/` in numeric order against the PostgreSQL database:

1. `000_core_schema.sql`
2. `001_complaint_lifecycle.sql`
3. `002_refresh_tokens.sql`
4. `003_notification_outbox.sql`
5. `004_complaint_sla.sql`
6. `005_operational_indexes.sql`
7. `006_outbox_idempotency.sql`
8. `007_private_evidence.sql`
9. `008_feed_indexes.sql`
10. `009_organization_verification.sql`

You can apply them with the configured database environment using `npm run migrate`. Take a database backup before applying production migrations and verify `/ready` afterward.

## Docker development

Start PostgreSQL and Redis locally with `docker compose -f docker-compose.dev.yml up -d`, configure the backend `.env` to use the local database and `REDIS_URL=redis://127.0.0.1:6379`, then run `npm run migrate` and `npm run dev`. The full API container stack can be started with `docker compose up --build`.

The API container waits for PostgreSQL, applies numbered migrations automatically, and then starts the server.
Docker Compose also starts Redis at `redis://redis:6379`; the API gracefully falls back to PostgreSQL when Redis is unavailable.
When `REDIS_URL` is configured, Socket.IO uses the Redis adapter so realtime rooms work across multiple API instances.
Authentication rate limiting also uses Redis when configured, keeping brute-force protection consistent across instances.

## API documentation and CI

The OpenAPI specification is available at `docs/openapi.yaml`. Backend tests and syntax validation run automatically through `.github/workflows/backend-ci.yml` on backend changes.
The running API also serves it at `/docs/openapi.yaml`.
The security design and production checklist are documented in `docs/SECURITY.md`.
The service boundaries and request flow are documented in `docs/ARCHITECTURE.md`.
The performance optimizations and measurement plan are documented in `docs/PERFORMANCE.md`.
The release and rollback procedure is documented in `docs/DEPLOYMENT.md`.
The project capabilities and verification summary are tracked in `CHANGELOG.md`.
Run `npm run verify` for the complete backend test verification command.
Request IDs are returned through `x-request-id`; lightweight request metrics are available at `/metrics`.
The readiness response reports PostgreSQL status and whether optional Redis scaling support is available.
Run `powershell -ExecutionPolicy Bypass -File scripts/smoke-test.ps1` for a repeatable local deployment smoke test.
Import `docs/ResolveNow.postman_collection.json` into Postman for a ready-made demo and verification workflow.

For production rollout, apply migrations in numeric order using a reviewed PostgreSQL migration tool or transaction-aware deployment job. Verify `/health` and `/ready` after deployment, then test login, refresh, assignment, status transition, and notification delivery flows.

## 15. License
This project has been developed for academic purposes as part of a Final Year Project.
## Production deployment

Use `docker-compose.prod.yml` for a production-style local deployment. It requires
environment variables instead of development credentials:

```powershell
$env:DB_NAME = "resolvenow"
$env:DB_USER = "resolvenow"
$env:DB_PASSWORD = "use-a-long-secret"
$env:JWT_SECRET = "use-a-different-long-secret"
$env:FRONTEND_URL = "https://your-frontend.example.com"
docker compose -f docker-compose.prod.yml up --build -d
```

The API, PostgreSQL and Redis services have health checks. The API container runs
database migrations before starting and exposes `/health`, `/ready` and `/metrics`.

## Performance smoke test

Run a repeatable readiness-latency check against a running API:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\perf-smoke.ps1 -Requests 50
```

This reports average, p95, minimum and maximum latency. It is a smoke benchmark,
not a replacement for a representative load test with authenticated feed traffic.
