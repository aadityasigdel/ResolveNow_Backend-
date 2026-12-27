#!/bin/sh
set -e

echo "Waiting for PostgreSQL..."
until node -e "const net=require('net'); const s=net.connect(5432, process.env.DB_HOST || 'postgres'); s.on('connect',()=>{s.end();process.exit(0)}); s.on('error',()=>process.exit(1));"; do
  sleep 2
done

echo "Applying database migrations..."
node scripts/migrate.js

echo "Starting ResolveNow API..."
exec node --max-http-header-size=32768 src/index.js
