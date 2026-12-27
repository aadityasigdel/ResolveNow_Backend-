require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('../src/db');

const users = [
  ['Test Citizen', 'citizen@resolvenow.local', 'user'],
  ['Test Administrator', 'admin@resolvenow.local', 'admin'],
  ['Test Organization', 'organization@resolvenow.local', 'organization'],
];

async function seed() {
  const password = await bcrypt.hash('Test@12345', 10);

  for (const [name, email, role] of users) {
    await pool.query(
      `INSERT INTO users
        (name, email, password, role, istrackerverified, is_active, is_blocked, auth_provider)
       VALUES ($1, $2, $3, $4, TRUE, TRUE, FALSE, 'local')
       ON CONFLICT (email) DO UPDATE SET
         name = EXCLUDED.name,
         password = EXCLUDED.password,
         role = EXCLUDED.role,
         istrackerverified = TRUE,
         is_active = TRUE,
         is_blocked = FALSE`,
      [name, email, password, role],
    );
  }

  await pool.end();
  console.log('Created or updated 3 local test users.');
}

seed().catch((error) => {
  console.error('Could not seed test users:', error.message);
  process.exitCode = 1;
});
