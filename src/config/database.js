/******************************************************************************
 * @fileoverview MySQL Connection Pool Configuration
 *
 * Initializes and exports the shared `mysql2/promise` connection pool using
 * validated environment settings from `src/config/env.js`. Applies finite queue
 * limits, explicit connection timeouts, UTF-8 multibyte support (`utf8mb4`),
 * and TCP keep-alive to protect application availability.
 *****************************************************************************/

const mysql = require('mysql2/promise');
const env = require('./env');

const pool = mysql.createPool({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.name,
    waitForConnections: true,
    connectionLimit: env.db.connectionLimit,
    queueLimit: 50,
    connectTimeout: 10_000,
    charset: 'utf8mb4',
    timezone: 'Z',
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
});

module.exports = pool;
