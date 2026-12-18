/******************************************************************************
 * @fileoverview Express Application Entrypoint & HTTP Edge Pipeline
 *
 * Orchestrates the outOfBounds web server with defense-in-depth ordering:
 * 1. Fail-fast environment loading (`src/config/env.js`) on line 1
 * 2. Request correlation ID (`X-Request-Id`) and Helmet security headers (strict CSP,
 *    production-only HSTS, Referrer-Policy, Permissions-Policy, no X-Powered-By)
 * 3. Fast-path 204/health routes and static asset serving before auth/DB middleware
 * 4. Bounded body parsers (`16kb`), cookie parser, CORS/anti-CSRF origin guard
 * 5. Passive session decoding (`authMiddleware`) and EJS route context
 * 6. Hybrid 404/500 error handlers (JSON for `/api/*`, EJS `error` view for SSR)
 * 7. Graceful shutdown (`SIGTERM`/`SIGINT`) and global process fault handlers
 *
 * Exports `{ app, startServer }` so Phase 3 integration tests (`supertest`) can
 * import `app` without binding a TCP port.
 *****************************************************************************/

const env = require('./src/config/env');
const { buildArticleCoverPath } = require('./src/utils/editorialUrls');
const { DRAFTS_DIR, resolveDraftFilePath } = require('./src/utils/editorialDrafts');

const fs = require('node:fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const path = require('path');

const databasePool = require('./src/config/database');
const { closeTransporter } = require('./src/services/emailService');
const requestIdMiddleware = require('./src/middlewares/requestIdMiddleware');
const csrfOriginMiddleware = require('./src/middlewares/csrfOriginMiddleware');
const authMiddleware = require('./src/middlewares/authMiddleware');
const routeContextMiddleware = require('./src/middlewares/routeContextMiddleware');
const routes = require('./src/routes');
const { printConsoleError, printInfo } = require('./src/utils/logger');
const { isApiRequest, sendError } = require('./src/utils/httpResponses');

const BODY_PAYLOAD_LIMIT = '16kb';
const SHUTDOWN_FORCE_TIMEOUT_MS = 10_000;

/**
 * Builds and configures the Express application instance without listening on
 * a network socket (enabling deterministic integration testing).
 *
 * @returns {import('express').Express} Configured Express application.
 */
function createApp() {
    const app = express();

    // Core Express settings
    app.disable('x-powered-by');
    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, 'src', 'views'));
    app.locals.buildArticleCoverPath = buildArticleCoverPath;
    app.set('trust proxy', env.trustProxy ? 1 : false);

    // 1. Correlation ID first so every downstream log and response carries X-Request-Id
    app.use(requestIdMiddleware);

    // 2. HTTP security headers (OWASP A05 / Secure Headers Project)
    app.use(
        helmet({
            contentSecurityPolicy: {
                directives: {
                    defaultSrc: ["'self'"],
                    scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
                    styleSrc: ["'self'", 'https://fonts.googleapis.com'],
                    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
                    imgSrc: ["'self'", 'data:', 'https:'],
                    connectSrc: ["'self'"],
                    objectSrc: ["'none'"],
                    baseUri: ["'self'"],
                    formAction: ["'self'"],
                    frameAncestors: ["'none'"],
                    upgradeInsecureRequests: env.isProduction ? [] : null
                }
            },
            // Prevents query tokens (?resetToken=, ?verificationToken=) from leaking to 3rd parties
            // while preserving same-origin Referer for safe post-logout redirects
            referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
            hsts: env.isProduction
                ? {
                      maxAge: 31_536_000,
                      includeSubDomains: true
                  }
                : false
        })
    );

    // Restrict powerful browser APIs not used by the platform
    app.use((_req, res, next) => {
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        return next();
    });

    // 3. Lightweight infrastructure/browser endpoints and static assets (before auth)
    app.use('/.well-known/appspecific/com.chrome.devtools.json', (_req, res) => {
        return res.status(204).end();
    });
    app.get('/favicon.ico', (_req, res) => res.status(204).end());
    app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));

    // Dev-only SSE live-reload endpoint for `npm run dev:editorial` (strictly disabled outside development)
    if (env.editorialPreview) {
        app.get('/dev/editorial-reload', (req, res) => {
            const resolved = resolveDraftFilePath(req.query.slug);
            if (!resolved) {
                return res.status(400).end();
            }

            const targetFilename = path.basename(resolved.filePath);
            fs.mkdirSync(DRAFTS_DIR, { recursive: true });

            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.flushHeaders();
            res.write(': connected\n\n');

            let debounceTimer = null;
            let watcher = null;
            try {
                watcher = fs.watch(DRAFTS_DIR, (_eventType, filename) => {
                    if (filename && filename !== targetFilename) return;
                    if (debounceTimer) clearTimeout(debounceTimer);
                    debounceTimer = setTimeout(() => {
                        res.write(`event: reload\ndata: ${Date.now()}\n\n`);
                    }, 120);
                });
            } catch {
                // Fail silently in dev if OS watcher limit is reached; manual F5 still works
            }

            const keepAliveTimer = setInterval(() => {
                res.write(': keepalive\n\n');
            }, 25_000);

            req.on('close', () => {
                clearInterval(keepAliveTimer);
                if (debounceTimer) clearTimeout(debounceTimer);
                if (watcher) watcher.close();
            });
            return undefined;
        });
    }

    app.use(
        express.static(path.join(__dirname, 'public'), {
            dotfiles: 'ignore',
            maxAge: env.isProduction ? '1d' : 0
        })
    );
    app.use('/media', require('./src/routes/mediaRoutes'));

    // 4. Bounded body parsers, cookies, and CORS/anti-CSRF origin protection
    app.use(express.json({ limit: BODY_PAYLOAD_LIMIT }));
    app.use(express.urlencoded({ extended: false, limit: BODY_PAYLOAD_LIMIT }));
    app.use(cookieParser());
    app.use(csrfOriginMiddleware);

    // 5. Passive session authentication and EJS route context
    app.use(authMiddleware);
    app.use(routeContextMiddleware);

    // 6. Application routes (`/api/*` + SSR `/`)
    app.use('/', routes);

    // 7. Hybrid 404 Not Found handler (JSON for API, EJS view for SSR pages)
    app.use((req, res) => {
        if (isApiRequest(req)) {
            return res.status(404).json({
                success: false,
                messageEn: 'Resource not found.',
                messagePt: 'Recurso não encontrado.'
            });
        }

        return res.status(404).render('error', { statusCode: 404 });
    });

    // 8. Global error handler differentiating client payload errors (400/413) from 500s
    app.use((error, req, res, next) => {
        if (res.headersSent) {
            return next(error);
        }

        const isParseError = error.type === 'entity.parse.failed';
        const isTooLargeError = error.type === 'entity.too.large';
        const statusCode = isTooLargeError ? 413 : isParseError ? 400 : 500;

        if (statusCode >= 500) {
            printConsoleError('SYS_ERROR_UNHANDLED_EXCEPTION', error, req);
        }

        if (isApiRequest(req)) {
            const messages =
                statusCode === 413
                    ? {
                          messageEn: 'Request payload exceeds the allowed size limit.',
                          messagePt: 'O corpo da requisição excede o limite de tamanho permitido.'
                      }
                    : statusCode === 400
                      ? {
                            messageEn: 'Malformed JSON request body.',
                            messagePt: 'Corpo da requisição JSON malformado.'
                        }
                      : {
                            messageEn: 'Internal server error. Please try again later.',
                            messagePt: 'Erro interno do servidor. Tente novamente mais tarde.'
                        };

            return sendError(res, statusCode, messages);
        }

        return res.status(statusCode).render('error', { statusCode });
    });

    return app;
}

const app = createApp();

/**
 * Starts the HTTP server and registers graceful shutdown (`SIGTERM`/`SIGINT`)
 * and global uncaught fault handlers.
 *
 * @returns {import('http').Server} Active Node.js HTTP server instance.
 */
function startServer() {
    const server = app.listen(env.port, () => {
        printInfo(
            'SYS_INFO_SERVER_STARTED',
            `Server running in [${env.nodeEnv}] mode at ${env.appUrl} (port ${env.port})`
        );
    });

    let isShuttingDown = false;

    /**
     * Gracefully stops accepting new connections, closes SMTP/MySQL resources,
     * and exits cleanly with a bounded safety timeout.
     *
     * @param {string} signal - Triggering OS signal or fault label.
     * @param {number} [exitCode=0] - Process exit status code.
     */
    function gracefulShutdown(signal, exitCode = 0) {
        if (isShuttingDown) {
            return;
        }
        isShuttingDown = true;

        printInfo('SYS_INFO_SERVER_SHUTDOWN', `Received ${signal}. Starting graceful shutdown...`);

        const forceTimer = setTimeout(() => {
            printConsoleError(
                'SYS_ERROR_UNHANDLED_EXCEPTION',
                new Error(
                    `Graceful shutdown timed out after ${SHUTDOWN_FORCE_TIMEOUT_MS}ms. Forcing exit.`
                )
            );
            process.exit(1);
        }, SHUTDOWN_FORCE_TIMEOUT_MS);
        forceTimer.unref();

        server.close(async (closeError) => {
            try {
                closeTransporter();
                await databasePool.end();

                if (closeError) {
                    printConsoleError('SYS_ERROR_UNHANDLED_EXCEPTION', closeError);
                    process.exit(1);
                }

                printInfo('SYS_INFO_SERVER_SHUTDOWN', 'HTTP server and MySQL pool closed cleanly.');
                process.exit(exitCode);
            } catch (cleanupError) {
                printConsoleError('SYS_ERROR_UNHANDLED_EXCEPTION', cleanupError);
                process.exit(1);
            }
        });
    }

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));
    process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));

    process.on('unhandledRejection', (reason) => {
        printConsoleError('SYS_ERROR_UNHANDLED_EXCEPTION', reason);
    });

    process.on('uncaughtException', (error) => {
        printConsoleError('SYS_ERROR_UNHANDLED_EXCEPTION', error);
        gracefulShutdown('uncaughtException', 1);
    });

    return server;
}

if (require.main === module) {
    startServer();
}

module.exports = { app, createApp, startServer };
