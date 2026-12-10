/**
 * @fileoverview Secure HTTP client helpers for frontend JSON requests.
 * Centralizes fetch calls with AbortController timeouts, same-origin credentials,
 * no-store caching, and defensive JSON parsing.
 */

/* ==========================================================================
 * HTTP Configuration Constants
 * ========================================================================== */

export const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

/* ==========================================================================
 * Public Request Helpers
 * ========================================================================== */

/**
 * Sends a JSON HTTP request (`POST`, `PATCH`, `PUT`, `DELETE`) with an
 * AbortController timeout without throwing on HTTP error status codes so
 * callers can branch cleanly on status.
 *
 * @param {string} url - Relative API endpoint or URL.
 * @param {object} [options] - Request options.
 * @param {string} [options.method='POST'] - HTTP method.
 * @param {Record<string, unknown>} [options.payload] - Optional JSON body payload.
 * @param {number} [options.timeoutMs=15000] - Timeout threshold in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function requestJson(
    url,
    { method = 'POST', payload, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}
) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const headers = { Accept: 'application/json' };
        const fetchOptions = {
            method,
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
            signal: controller.signal
        };

        if (payload instanceof FormData) {
            fetchOptions.body = payload;
        } else if (payload !== undefined) {
            headers['Content-Type'] = 'application/json';
            fetchOptions.body = JSON.stringify(payload);
        }

        const response = await fetch(url, fetchOptions);

        // Parse JSON only when Content-Type confirms JSON to avoid SyntaxError on HTML error pages
        const contentType = response.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
            ? await response.json().catch(() => ({}))
            : {};

        return { ok: response.ok, status: response.status, data };
    } catch (error) {
        if (error?.name === 'AbortError') {
            const timeoutError = new Error(
                'O servidor demorou para responder. Tente novamente em instantes.'
            );
            timeoutError.isApiError = true;
            timeoutError.isTimeoutError = true;
            throw timeoutError;
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * Sends a JSON POST request with an AbortController timeout without throwing on
 * HTTP error status codes (e.g., 401, 429) so callers can branch on status.
 *
 * @param {string} url - Relative API endpoint or URL.
 * @param {Record<string, unknown>} payload - Request body object to serialize as JSON.
 * @param {object} [options] - Optional request settings.
 * @param {number} [options.timeoutMs=15000] - Timeout threshold in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function postJson(url, payload, { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}) {
    return requestJson(url, { method: 'POST', payload, timeoutMs });
}

/**
 * Sends a JSON PATCH request with an AbortController timeout without throwing
 * on HTTP error status codes.
 *
 * @param {string} url - Relative API endpoint or URL.
 * @param {Record<string, unknown>} payload - Partial update payload to serialize as JSON.
 * @param {object} [options] - Optional request settings.
 * @param {number} [options.timeoutMs=15000] - Timeout threshold in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function patchJson(url, payload, { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}) {
    return requestJson(url, { method: 'PATCH', payload, timeoutMs });
}

/**
 * Sends a JSON PUT request with an AbortController timeout without throwing on
 * HTTP error status codes.
 *
 * @param {string} url - Relative API endpoint or URL.
 * @param {Record<string, unknown>} [payload] - Optional JSON payload.
 * @param {object} [options] - Optional request settings.
 * @param {number} [options.timeoutMs=15000] - Timeout threshold in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function putJson(url, payload, { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}) {
    return requestJson(url, { method: 'PUT', payload, timeoutMs });
}

/**
 * Sends a JSON GET request with an AbortController timeout without throwing on
 * HTTP error status codes.
 *
 * @param {string} url - Relative API endpoint or URL.
 * @param {object} [options] - Optional request settings.
 * @param {number} [options.timeoutMs=15000] - Timeout threshold in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function getJson(url, { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}) {
    return requestJson(url, { method: 'GET', timeoutMs });
}

/**
 * Sends a multipart/form-data POST request (e.g., avatar image upload) with an
 * AbortController timeout without manually overriding the multipart boundary header.
 *
 * @param {string} url - Relative API endpoint.
 * @param {FormData} formData - Multipart payload.
 * @param {object} [options] - Optional request settings.
 * @param {number} [options.timeoutMs=20000] - Timeout threshold in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function postFormData(url, formData, { timeoutMs = 20000 } = {}) {
    return requestJson(url, { method: 'POST', payload: formData, timeoutMs });
}

/**
 * Sends a JSON DELETE request (optionally carrying a JSON body payload) with an
 * AbortController timeout without throwing on HTTP error status codes.
 *
 * @param {string} url - Relative API endpoint or URL.
 * @param {object} [options] - Optional request settings.
 * @param {Record<string, unknown>} [options.payload] - Optional JSON body payload.
 * @param {number} [options.timeoutMs=15000] - Timeout threshold in milliseconds.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function deleteJson(url, { payload, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}) {
    return requestJson(url, { method: 'DELETE', payload, timeoutMs });
}

/**
 * Sends a JSON POST request and throws a typed Error (isApiError) when the
 * HTTP status is not OK, preventing raw network/technical errors from leaking.
 *
 * @param {string} url - Target API endpoint.
 * @param {Record<string, unknown>} payload - Serialized JSON request payload.
 * @param {object} [options] - Optional timeout and fallback error message.
 * @param {number} [options.timeoutMs=15000] - Request timeout in milliseconds.
 * @param {string} [options.defaultErrorMessage] - Fallback PT-BR message for non-OK responses.
 * @returns {Promise<Record<string, any>>} Parsed JSON payload on success.
 */
export async function postJsonSafe(
    url,
    payload,
    {
        timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
        defaultErrorMessage = 'Não foi possível processar a solicitação.'
    } = {}
) {
    const { ok, status, data } = await postJson(url, payload, { timeoutMs });

    if (!ok) {
        const apiError = new Error(data.messagePt || defaultErrorMessage);
        apiError.isApiError = true;
        apiError.status = status;
        throw apiError;
    }

    return data;
}

/**
 * Extracts a safe user-facing PT-BR error message without exposing internal
 * exceptions or stack details in the UI.
 *
 * @param {unknown} error - Caught error from a fetch or API call.
 * @param {string} [fallbackMessage] - Default message shown on network or unknown errors.
 * @returns {string} Safe PT-BR message suitable for UI rendering.
 */
export function getFriendlyErrorMessage(
    error,
    fallbackMessage = 'Ocorreu um erro interno ao processar a solicitação. Tente novamente em instantes.'
) {
    if (error?.isApiError && typeof error.message === 'string' && error.message.trim()) {
        return error.message;
    }
    return fallbackMessage;
}
