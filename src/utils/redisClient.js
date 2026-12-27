const { createClient } = require('redis');

const redisUrl = process.env.REDIS_URL;
const client = redisUrl ? createClient({ url: redisUrl }) : null;
let connected = false;

if (client) {
  client.on('error', (error) => {
    connected = false;
    if (process.env.NODE_ENV !== 'test') console.error('Redis error:', error.message);
  });
}

const connectRedis = async () => {
  if (!client) return null;
  if (!connected && !client.isOpen) {
    try {
      await client.connect();
      connected = true;
    } catch (error) {
      connected = false;
    }
  }
  return connected ? client : null;
};

const getCachedJson = async (key) => {
  const redis = await connectRedis();
  if (!redis) return null;
  try {
    const value = await redis.get(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
};

const setCachedJson = async (key, value, ttlSeconds = 30) => {
  const redis = await connectRedis();
  if (!redis) return false;
  try {
    await redis.set(key, JSON.stringify(value), { EX: ttlSeconds });
    return true;
  } catch {
    return false;
  }
};

module.exports = { connectRedis, getCachedJson, setCachedJson };
