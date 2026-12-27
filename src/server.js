import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import app from "./app.js";
import { config } from "./config.js";
import { pool } from "./db.js";
import { redis } from "./redis.js";
const here=path.dirname(fileURLToPath(import.meta.url));
const schema=await fs.readFile(path.resolve(here,"../database/schema.sql"),"utf8");
await pool.query(schema);
const server=app.listen(config.port,()=>console.log(`Tomato Live API listening on ${config.port}`));
async function stop(){server.close();await pool.end();redis.disconnect();process.exit(0)}
process.on("SIGTERM",stop);process.on("SIGINT",stop);
