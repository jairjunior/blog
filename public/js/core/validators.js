/******************************************************************************
 * MÓDULO DE VALIDAÇÃO E SANITIZAÇÃO NO CLIENTE (CORE)
 * Centraliza expressões regulares lineares (seguras contra ReDoS) e validações
 * de redirecionamento interno (Zero-Trust contra Open Redirect — CWE-601).
 *****************************************************************************/

/*---------------------------------------------------------------------------*/
/* Expressões regulares compartilhadas com os contratos do backend            */
/*---------------------------------------------------------------------------*/
export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Mínimo 8 caracteres, 1 maiúscula, 1 minúscula, 1 número e 1 caractere especial
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&#.\-_])[A-Za-z\d@$!%*?&#.\-_]{8,}$/;


/*---------------------------------------------------------------------------*/
/* Valida formato básico de endereço de e-mail                                */
/*---------------------------------------------------------------------------*/
/**
 * Verifica se a string fornecida corresponde a um formato de e-mail válido.
 *
 * @param {string} email - Endereço de e-mail já normalizado.
 * @returns {boolean} Verdadeiro se válido.
 */
export function isValidEmail(email) {
    return typeof email === 'string' && EMAIL_REGEX.test(email);
}


/*---------------------------------------------------------------------------*/
/* Valida complexidade mínima da senha                                        */
/*---------------------------------------------------------------------------*/
/**
 * Verifica se a senha atende aos requisitos mínimos de segurança do sistema.
 *
 * @param {string} password - Senha em texto claro informada no formulário.
 * @returns {boolean} Verdadeiro se atender à política de complexidade.
 */
export function isStrongPassword(password) {
    return typeof password === 'string' && PASSWORD_REGEX.test(password);
}


/*---------------------------------------------------------------------------*/
/* Proteção Zero-Trust contra Open Redirect no navegador (CWE-601)            */
/*---------------------------------------------------------------------------*/
/**
 * Garante que o destino de redirecionamento é um caminho relativo interno seguro,
 * bloqueando esquemas externos (https://), protocol-relative (//) e barras invertidas (\).
 *
 * @param {unknown} url - Destino retornado pela API ou query string.
 * @returns {boolean} Verdadeiro apenas para caminhos relativos internos seguros.
 */
export function isSafeInternalRedirect(url) {
    return typeof url === 'string' &&
        url.startsWith('/') &&
        !url.startsWith('//') &&
        !url.includes('\\');
}
