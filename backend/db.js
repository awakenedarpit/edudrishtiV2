import pool from "./db.js";
import pg from "pg";


const { Pool } = pg;

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    },
    max: 2,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

export default pool;