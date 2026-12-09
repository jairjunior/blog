/******************************************************************************
 * @fileoverview Reusable Route Parameter & Payload Validation Middlewares
 *
 * Centralizes Zod `safeParse` checks at the Express route edge, attaching
 * normalized allowlisted outputs to `req.validatedSlugs`, `req.validatedParamId`,
 * and `req.validatedBody` while preserving explicit per-route authorization.
 *****************************************************************************/

const { slugSchema, positiveIntIdSchema } = require('../utils/validators');
const { sendError } = require('../utils/httpResponses');

const ARTICLE_NOT_FOUND_JSON = Object.freeze({
    messageEn: 'Article not found.',
    messagePt: 'Artigo não encontrado.'
});

const ARTICLE_NOT_FOUND_SSR = Object.freeze({
    statusCode: 404,
    errorTitle: '404: Artigo Perdido no Espaço!',
    errorMessage:
        'O artigo que você procura não foi encontrado neste endereço. Ele pode ter sido movido ou o link contém algum caractere fora do lugar.'
});

/**
 * Validates `:categorySlug` and `:articleSlug` route parameters via `slugSchema`
 * and attaches `{ categorySlug, articleSlug }` to `req.validatedSlugs`.
 *
 * @param {{ mode?: 'json' | 'ssr' }} [options] - Response format on invalid slug.
 * @returns {import('express').RequestHandler}
 */
function validateArticleSlugsParam({ mode = 'json' } = {}) {
    return (req, res, next) => {
        const parsedCategory = slugSchema.safeParse(req.params?.categorySlug);
        const parsedArticle = slugSchema.safeParse(req.params?.articleSlug);

        if (!parsedCategory.success || !parsedArticle.success) {
            if (mode === 'ssr') {
                return res.status(404).render('error', { ...ARTICLE_NOT_FOUND_SSR });
            }
            return sendError(res, 404, ARTICLE_NOT_FOUND_JSON);
        }

        req.validatedSlugs = {
            categorySlug: parsedCategory.data,
            articleSlug: parsedArticle.data
        };
        return next();
    };
}

/**
 * Validates a numeric route parameter via `positiveIntIdSchema` and attaches
 * the parsed positive integer to `req.validatedParamId`.
 *
 * @param {string} [paramName='id'] - Route parameter name.
 * @param {{ messageEn: string, messagePt: string }} [errorMessages] - Localized 400 payload.
 * @returns {import('express').RequestHandler}
 */
function validatePositiveIntParam(
    paramName = 'id',
    errorMessages = {
        messageEn: 'Invalid resource ID.',
        messagePt: 'ID de recurso inválido.'
    }
) {
    return (req, res, next) => {
        const parsed = positiveIntIdSchema.safeParse(req.params?.[paramName]);
        if (!parsed.success) {
            return sendError(res, 400, errorMessages);
        }

        req.validatedParamId = parsed.data;
        return next();
    };
}

/**
 * Validates `req.body` against a Zod schema (stripping undeclared keys — CWE-915)
 * and attaches the parsed data to `req.validatedBody`.
 *
 * @param {import('zod').ZodTypeAny} schema - Zod object schema.
 * @param {((issues: import('zod').ZodIssue[]) => { messageEn: string, messagePt: string }) | { messageEn: string, messagePt: string }} errorMapper
 *   Static error payload or callback mapping Zod issues to localized messages.
 * @returns {import('express').RequestHandler}
 */
function validateBody(schema, errorMapper) {
    return (req, res, next) => {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            const payload =
                typeof errorMapper === 'function' ? errorMapper(parsed.error.issues) : errorMapper;
            return sendError(res, 400, payload);
        }

        req.validatedBody = parsed.data;
        return next();
    };
}

module.exports = {
    ARTICLE_NOT_FOUND_JSON,
    ARTICLE_NOT_FOUND_SSR,
    validateArticleSlugsParam,
    validatePositiveIntParam,
    validateBody
};
