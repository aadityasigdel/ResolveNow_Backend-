const fs = require('fs');
const path = require('path');
const pool = require('../src/db');

const migrationsDir = path.join(__dirname, '..', 'migrations');

async function run() {
  const files = fs.readdirSync(migrationsDir)
    .filter((file) => /^\d+_.*\.sql$/.test(file))
    .sort();

  if (files.length === 0) {
    console.log('No migrations found.');
    return;
  }

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    console.log(`Applying ${file}...`);
    await pool.query(sql);
    console.log(`Applied ${file}`);
  }
}

run()
  .catch((error) => {
    console.error('Migration failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (typeof pool.end === 'function') await pool.end();
  });
