/******************************************************************************
 * MÓDULO DE COMUNICAÇÃO HTTP SEGURA (CORE)
 * Centraliza requisições assíncronas JSON via fetch com controle de timeout
 * (AbortController), política same-origin e leitura defensiva de respostas.
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Constantes de configuração HTTP                                            */
/*---------------------------------------------------------------------------*/
export const DEFAULT_REQUEST_TIMEOUT_MS = 15000;


/*---------------------------------------------------------------------------*/
/* Executa requisição POST JSON retornando { ok, status, data } sem lançar    */
/* exceção para status HTTP de negócio (ex.: 401, 429), protegendo contra     */
/* respostas não-JSON e travamento de rede via AbortController.               */
/*---------------------------------------------------------------------------*/
/**
 * Envia um payload JSON via POST com timeout configurável.
 *
 * @param {string} url - Caminho relativo ou URL da API de destino.
 * @param {Record<string, unknown>} payload - Objeto serializado no corpo da requisição.
 * @param {object} [options] - Opções adicionais da requisição.
 * @param {number} [options.timeoutMs=15000] - Limite em milissegundos antes de abortar.
 * @returns {Promise<{ ok: boolean, status: number, data: Record<string, any> }>}
 */
export async function postJson(url, payload, { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS } = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        // Só tenta decodificar JSON quando o Content-Type confirma resposta JSON (evita SyntaxError em páginas HTML de erro)
        const contentType = response.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
            ? await response.json().catch(() => ({}))
            : {};

        return { ok: response.ok, status: response.status, data };
    } catch (error) {
        if (error?.name === 'AbortError') {
            const timeoutError = new Error('O servidor demorou para responder. Tente novamente em instantes.');
            timeoutError.isApiError = true;
            timeoutError.isTimeoutError = true;
            throw timeoutError;
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}


/*---------------------------------------------------------------------------*/
/* Executa POST JSON lançando erro tipado quando a resposta HTTP não for OK.  */
/*---------------------------------------------------------------------------*/
/**
 * Envia payload JSON e lança um Error enriquecido (isApiError) caso !response.ok.
 *
 * @param {string} url - Endpoint da API.
 * @param {Record<string, unknown>} payload - Dados enviados no corpo.
 * @param {object} [options] - Configurações de timeout e mensagem padrão.
 * @param {number} [options.timeoutMs=15000] - Tempo limite da requisição.
 * @param {string} [options.defaultErrorMessage] - Mensagem amigável de fallback para erros HTTP.
 * @returns {Promise<Record<string, any>>} Corpo JSON retornado pelo servidor em caso de sucesso.
 */
export async function postJsonSafe(
    url,
    payload,
    { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, defaultErrorMessage = 'Não foi possível processar a solicitação.' } = {}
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


/*---------------------------------------------------------------------------*/
/* Extrai mensagem amigável de erro sem vazar exceções técnicas na interface. */
/*---------------------------------------------------------------------------*/
/**
 * Seleciona mensagem segura para exibição ao usuário final em blocos catch.
 *
 * @param {unknown} error - Erro capturado durante requisição fetch.
 * @param {string} fallbackMessage - Texto padrão em caso de falha de rede ou erro desconhecido.
 * @returns {string} Mensagem segura em português para exibição na UI.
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
