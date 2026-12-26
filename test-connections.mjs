import "dotenv/config";
import pg from "pg";
import Redis from "ioredis";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL
});

const redis = new Redis(process.env.REDIS_URL);

try {
  const result = await pool.query("SELECT NOW()");
  console.log("PostgreSQL connected:", result.rows[0].now);

  const pong = await redis.ping();
  console.log("Redis connected:", pong);
} catch (error) {
  console.error("Connection failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
  redis.disconnect();
}
