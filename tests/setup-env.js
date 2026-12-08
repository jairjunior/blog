/******************************************************************************
 * @fileoverview Deterministic Test Environment Bootstrap
 *
 * Preloaded via `node --require ./tests/setup-env.js --test ...` before any
 * application module executes. Populates safe, non-secret environment values
 * so `src/config/env.js` passes fail-fast validation identically on developer
 * machines and in GitHub Actions CI without requiring a `.env` file, MySQL
 * server, or SMTP credentials.
 *****************************************************************************/

const TEST_ENV_DEFAULTS = Object.freeze({
    NODE_ENV: 'development',
    PORT: '3000',
    APP_URL: 'http://localhost:3000',
    CORS_ORIGIN: 'http://localhost:3000',
    JWT_SECRET: 'test-only-jwt-secret-key-at-least-32-chars-long!',
    DB_HOST: '127.0.0.1',
    DB_PORT: '3306',
    DB_USER: 'test_user',
    DB_PASSWORD: 'test_password',
    DB_NAME: 'test_outofbounds_db',
    DB_CONNECTION_LIMIT: '5',
    EMAIL_HOST: 'smtp.test.local',
    EMAIL_PORT: '465',
    EMAIL_USER: 'noreply@test.local',
    EMAIL_PASS: 'test-smtp-pass',
    EMAIL_FROM: 'noreply@test.local',
    CONTACT_RECIPIENT_EMAIL: 'admin@test.local',
    ADMIN_NOTIFICATION_EMAIL: 'notifications@test.local',
    LOG_LEVEL: 'error',
    LOG_FORMAT: 'json',
    COMMENT_BLOCKLIST_PATH: '__disabled_for_deterministic_tests__'
});

// Force deterministic test values before `dotenv.config()` runs (dotenv will
// not overwrite variables that are already defined on `process.env`).
for (const [key, value] of Object.entries(TEST_ENV_DEFAULTS)) {
    process.env[key] = value;
}
