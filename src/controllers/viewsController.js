const articleModel = require('../models/articleModel');
const categoryModel = require('../models/categoryModel');
const commentModel = require('../models/commentModel');
const userModel = require('../models/userModel');
const jwt = require('jsonwebtoken');
const { setAuthCookie } = require('../utils/authUtils');
const { printConsoleError, printConsoleWarning, printSecurityAudit } = require('../utils/logger');


/******************************************************************************
 * Função para tratar requisições GET no caminho raiz '/'
 ******************************************************************************
 * Renderiza a página principal do site utilizando template EJS.
 *****************************************************************************/
const renderHomePage = async (req, res) => {
    try {
        const NUMBER_OF_LATEST_ARTICLES = 3;
        const latestArticles = await articleModel.getLatestArticles(NUMBER_OF_LATEST_ARTICLES);
        return res.render('index', { 
            latestArticles,
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });

    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_HOME_PAGE', error);
        return res.status(500).render('error', {
            statusCode: 500
        });
    }
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/artigos'
 ******************************************************************************
 * Renderiza a página que exibe todos os artigos do site utilizando template EJS.
 * Por padrão, os artigos serão renderizados do mais recente para o mais antigo.
 * Para modificar esse comportamento, utiliza-se a query string "filter" na URL.
 * 
 * Como essa view utiliza a template "category", é necessário passar manualmente
 * as variáveis categoryName e categoryDescription para a renderização não quebrar.
 *****************************************************************************/
const renderArticlesPage = async (req, res) => {
    try {
        const numberOfArticles = 18;
        const articles = await articleModel.getLatestArticles(numberOfArticles);
        const categoryName = 'Artigos';
        const categoryDescription = 'Todos os artigos do site outOfBounds estarão listados nesta página.';
        return res.render('category', { 
            articles,
            categoryName,
            categoryDescription,
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });

    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_ARTICLES_PAGE', error);
        return res.status(500).render('error', {
            statusCode: 500
        });
    }
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/artigos/:categorySlug'
 ******************************************************************************
 * Renderiza a página que exibe todos os artigos de uma determinada categoria
 * do site utilizando template EJS.
 * Os artigos são recuperados por meio do parâmetro "categorySlug", o qual é 
 * passado pela URL.
 *****************************************************************************/
const renderCategoryPage = async (req, res) => {
    try {
        const categorySlug = req.params.categorySlug;
        const category = await categoryModel.getCategoryBySlug(categorySlug);
        if(!category){
            return res.status(404).render('error', {
                statusCode: 404,
                errorTitle: '404: Categoria Fora de Órbita!',
                errorMessage: `Não encontramos essa categoria no nosso catálogo. Talvez ela tenha sido renomeada ou nunca tenha existido neste universo.`
            });
        }

        const articles = await articleModel.getArticlesByCategory(categorySlug);
        return res.render('category', {
            articles,
            categoryName: category.name,
            categoryDescription: category.description,
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });

    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_CATEGORY_PAGE', error);
        return res.status(500).render('error', {
            statusCode: 500
        });
    }
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/artigos/:categorySlug/:articleSlug'
 ******************************************************************************
 * Renderiza um artigo específico utilizando template EJS.
 * O conteúdo do artigo é recuperado por meio dos parâmetros "categorySlug" 
 * e "articleSlug" que são passados pela URL.
 *****************************************************************************/
const renderArticleBySlugs = async (req, res) => {
    try {
        const { categorySlug, articleSlug } = req.params;

        const article = await articleModel.getArticleBySlugs(categorySlug, articleSlug);
        if(!article){
            return res.status(404).render('error', {
                statusCode: 404,
                errorTitle: '404: Artigo Perdido no Espaço!',
                errorMessage: `O artigo que você procura não foi encontrado neste endereço. Ele pode ter sido movido ou o link contém algum caractere fora do lugar.`
            });
        }
        
        const comments = await commentModel.getComments(article.id);
        return res.render('article', {
            article,
            comments,
            user: res.locals.currentUser,
            currentUrl: req.originalUrl
        });

    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_SINGLE_ARTICLE_PAGE', error);
        return res.status(500).render('error', {
            statusCode: 500
        });
    }
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/sobre'
 ******************************************************************************
 * Renderiza a página "Sobre" utilizando template EJS.
 * Nenhuma informação dinâmica é necessária para essa página, então não há 
 * necessidade de buscar nada no banco de dados.
 *****************************************************************************/
const renderAboutPage = (req, res) => {
    return res.render('about', {
        user: res.locals.currentUser,
        currentUrl: req.originalUrl
    });
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/contato'
 ******************************************************************************
 * Renderiza a página "Contato" utilizando template EJS.
 * Nenhuma informação dinâmica é necessária para essa página, então não há 
 * necessidade de buscar nada no banco de dados.
 *****************************************************************************/
const renderContactPage = (req, res) => {
    return res.render('contact', {
        user: res.locals.currentUser,
        currentUrl: req.originalUrl
    });
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/register'
 ******************************************************************************
 * Renderiza a página onde o usuário pode se cadastrar no sistema preenchendo o
 * formulário que será enviado para o servidor.
 * Se o usuário já estiver logado, redireciona para a Página Inicial.
 *****************************************************************************/
const renderRegisterPage = (req, res) => {
    if (res.locals.currentUser && !res.locals.tokenFailure) {
        return res.redirect('/');
    }
    return res.render('register');
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/login'
 ******************************************************************************
 * Pega o parâmetro 'redirectTo' que é passado na URL como uma query string.
 * Esse parâmetro vai dizer para onde o usuário deve ser redirecionado após
 * efetuar o login com sucesso. Esse caminho é exatamente de onde o usuário 
 * veio e é para onde ele deve voltar.
 * Se o usuário já estiver logado, redireciona para a Página Inicial.
 *****************************************************************************/
const renderLoginPage = (req, res) => {
    if (res.locals.currentUser && !res.locals.tokenFailure) {
        return res.redirect('/');
    }
    
    // Sanitiza a query string evitando Open Redirect
    const rawRedirect = req.query.redirectTo;
    const isSafeUrl = typeof rawRedirect === 'string' &&
        rawRedirect.startsWith('/') &&
        !rawRedirect.startsWith('//') &&
        !rawRedirect.includes('\\');
    const redirectTo = isSafeUrl ? rawRedirect : '/';
    return res.render('login', { redirectTo });
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/recuperar-senha'
 ******************************************************************************
 * Renderiza a página onde o usuário pode solicitar a recuperação de sua senha
 * informando o e-mail cadastrado.
 * Se o usuário já estiver logado, redireciona para a Página Inicial.
 *****************************************************************************/
const renderForgotPasswordPage = (_, res) => {
    if (res.locals.currentUser && !res.locals.tokenFailure) {
        return res.redirect('/');
    }
    return res.render('forgot-password');
}


/******************************************************************************
 * Função para tratar requisições GET no caminho '/alterar-senha'
 ******************************************************************************
 * Essa rota será chamada quando o usuário estiver tentando resgatar o acesso
 * ao site. A validação acontecerá pelo Token JWT de Reset que será
 * encaminhado por e-mail e estará contido na URL.
 * O Token JWT de Reset será repassado para a view e ficará em um campo 
 * oculto do formulário. Ao digitar a nova senha e submeter o formulário, 
 * a rota '/api/auth/reset-password' vai receber os dados que serão processados
 * pelo método authController.resetPassword(). Esse método vai validar o token
 * e gravar a nova senha do usuário no banco de dados.
 *****************************************************************************/
const renderResetPasswordPage = async (req, res) => {
    const { resetToken } = req.query;

    // Se o Token JWT de Reset não consta na URL, redireciona para a Página Inicial
    if (!resetToken) {
        return res.redirect('/');
    }

    try {
        // Decodifica o Token JWT de Reset e verifica o payload
        // É necessário decodificar o token primeiro para buscar o usuário no 
        // banco de dados, pois o personalSecret utiliza a senha atual.
        const decoded = jwt.decode(resetToken);
        if (!decoded || !decoded.userId || !decoded.userEmail) {
            throw new Error('Invalid or malformed token. Could not decode it.')
        }

        // Busca o usuário no banco de dados
        const user = await userModel.getUserById(decoded.userId);
        if (!user) throw new Error('User not found in the database.');

        // Garante que o e-mail contido no Token JWT de Reset 
        // é o mesmo que está salvo no banco de dados.
        if (decoded.userEmail !== user.email){
            printConsoleWarning(
                'AUTH_WARN_RESET_TOKEN_INVALID',
                `Tentativa de troca de senha com e-mail alterado. E-mail do payload: [${decoded.userEmail}], E-mail do banco de dados: [${user.email}], IP: [${req.ip}]`
            );
            throw new Error(`The email contained in the Reset Token payload does not match the user's email stored in the database.`);
        }

        // Recria o secret personalizado utilizando a senha atual do usuário
        // Verifica o Token JWT de Reset
        const personalSecret = process.env.JWT_SECRET + user.password;
        jwt.verify(resetToken, personalSecret);

        // Se o token for válido, renderiza página repassando o resetToken
        // Também envia o e-mail para o navegador reconhecer a nova senha e atualizar
        // no gerenciador de senhas.
        return res.render('reset-password', {
            success: true,
            resetToken,
            email: user.email
        });

    } catch (error) {
        printConsoleError('VIEW_ERROR_RENDER_RESET_PASSWORD_PAGE', error);
        return res.render('reset-password', {
            success: false,
            messageEn: 'The recovery link is invalid or has already expired.\nPlease submit a new request to recover your password or contact the administrator.',
            messagePt: 'O link de recuperação é inválido ou já expirou.\nFaça uma nova solicitação para recuperar a senha.'
        });
    }
};

/******************************************************************************
 * Função para tratar requisições GET no caminho '/informacoes-para-verificar-conta'
 ******************************************************************************
 * Renderiza a página de instruções de verificação de e-mail pós-cadastro.
 * Recupera o e-mail e o primeiro nome do usuário autenticado via cookie (authToken).
 * Apresenta um botão de reenvio para o caso de o e-mail de verificação ter falhado.
 * Protege a rota contra acessos anônimos e redireciona usuários já verificados.
 *****************************************************************************/
const renderAccountVerifyInformationPage = (req, res) => {
    // Verifica se é um usuário anônimo ou se o Token JWT de Autenticação 
    // está com algum problema (expirado, inválido, malformado, etc).
    // Caso alguma das condições seja verdadeira, redireciona para fazer o login.
    if (!res.locals.currentUser || res.locals.tokenFailure === true) {
        return res.redirect('/login?redirectTo=/informacoes-para-verificar-conta');
    }

    // Verifica se o e-mail do usuário já está verificado.
    // Caso positivo, redireciona para a Página Inicial.
    if (res.locals.currentUser.isVerified === true) {
        return res.redirect('/');
    }

    // Lê e invalida imediatamente o cookie efêmero de transição pós-cadastro
    const isFirstVisitAfterRegister = Boolean(req.cookies && req.cookies.verifyContext === 'registered');
    if (req.cookies?.verifyContext) {
        res.clearCookie('verifyContext', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict'
        });
    }

    // Renderiza a página caso esteja logado e com isVerified = false
    // Verifica se houve erro no envio do e-mail de verificação.
    // Pega o e-mail e o primeiro nome contidos na variável local 'currentUser'.
    return res.render('account-verify-info', {
        email: res.locals.currentUser.email,
        firstName: res.locals.currentUser.firstName,
        verificationEmailFailed: req.query.error === 'email_failed',
        isFirstVisitAfterRegister
    });
};


/******************************************************************************
 * Função para tratar requisições GET no caminho '/verificar-conta'
 ******************************************************************************
 * Valida o Token JWT de Verificação enviado por e-mail, atualiza o status no 
 * banco de dados, emite um novo Token JWT de Autenticação atualizado e 
 * renderiza a view.
 * Esta rota é protegida contra usuários sem Token JWT de Verificação.
 *****************************************************************************/
const renderAccountVerifyPage = async (req, res) => {
    const { verificationToken } = req.query;
    
    // Se o Token JWT de Verificação não consta na URL, redireciona para a Página Inicial.
    if (!verificationToken || typeof verificationToken !== 'string') {
        return res.redirect('/');
    }
    
    // Decodifica o Token JWT de Verificação e verifica o payload.
    let decoded;
    try {
        decoded = jwt.verify(verificationToken, process.env.JWT_SECRET);
        if (!decoded || !decoded.userId || !decoded.userEmail) {
            throw new Error('Invalid or malformed verification token.');
        }
    } catch (tokenError) {
        printConsoleWarning(
            'AUTH_WARN_VERIFICATION_TOKEN_INVALID',
            `Tentativa de ativação de conta com token inválido ou expirado. Motivo: [${tokenError.message}], IP: [${req.ip}]`
        );
        return res.render('account-verify', {
            success: false,
            messageEn: 'The verification link is invalid or has already expired. Please request a new verification link.',
            messagePt: 'O link de verificação é inválido ou já expirou. Solicite um novo link de confirmação para ativar sua conta.'
        });
    }

    // Busca o usuário no banco de dados.
    let user;
    try{
        user = await userModel.getUserById(decoded.userId);
    } catch (userFetchError) {
        printConsoleError('VIEW_ERROR_VERIFY_ACCOUNT_DB_FETCH', userFetchError);
        return res.status(500).render('account-verify', {
            success: false,
            messageEn: 'An internal error occurred while verifying your account. Please try again later.',
            messagePt: 'Ocorreu um erro interno ao verificar sua conta. Tente novamente em alguns instantes.'
        });
    }
    
    // Verifica a existência do usuário e integridade do e-mail do token
    if (!user || user.email !== decoded.userEmail) {
        const decodedData = `ID: ${decoded.userId}, E-mail: ${decoded.userEmail}`;
        const dbEmail = user && user.email ? user.email : 'N/A (usuário não encontrado)';
        printConsoleWarning(
            'AUTH_WARN_VERIFY_USER_NOT_FOUND',
            `Token de Verificação válido aponta para usuário inexistente ou e-mail divergente. Payload: [${decodedData}], E-mail encontrado no banco de dados: [${dbEmail}], IP: [${req.ip}]`
        );
        return res.render('account-verify', {
            success: false,
            messageEn: 'The verification link is invalid or no longer corresponds to an active account.',
            messagePt: 'O link de verificação é inválido ou não corresponde a uma conta ativa.'
        });
    }
    
    // Se o usuário ainda não estiver verificado, atualiza o status de verificação no banco de dados
    // Atualiza também a variável user neste escopo para gerar o cookie de autenticação
    // Registra o log de Auditoria do evento de autenticação.
    try {
        if (!user.is_verified) {
            await userModel.updateVerificationStatusById(user.id, true);
            user.is_verified = true;
            printSecurityAudit(
                'AUTH_AUDIT_ACCOUNT_VERIFIED', 
                `Conta ativada com sucesso. Usuário ID: [${user.id}], E-mail: [${user.email}], IP: [${req.ip}]`
            );
        // Se usuário já estiver cadastrado, apenas imprime Warning, 
        // pois pode ser efeito de prefetching do servidor de e-mail ou antivírus
        } else {
            printConsoleWarning(
                'AUTH_WARN_ACCOUNT_ALREADY_VERIFIED',
                `O usuário [ID: ${user.id}, E-mail: ${user.email}] já está com a conta verificada. IP: [${req.ip}]`
            );
        }

        // Gera um novo Token JWT de Autenticação com isVerified: true para que o banner persistente 
        // suma imediatamente e o usuário ganhe acesso total ao site.
        setAuthCookie(res, user);
        
        // Renderiza a página de sucesso com o nome do usuário
        return res.render('account-verify', {
            success: true,
            userName: user.first_name
        });
    } catch (dbUpdateError) {
        printConsoleError('AUTH_ERROR_VERIFY_ACCOUNT_DB_UPDATE', dbUpdateError);
        return res.status(500).render('account-verify', {
            success: false,
            messageEn: 'An internal error occurred while activating your account. Please try again later.',
            messagePt: 'Ocorreu um erro interno ao ativar sua conta. Tente novamente em alguns instantes.'
        });
    }
};


/******************************************************************************
 * Exporta as funções para serem utilizadas pela aplicação.
 *****************************************************************************/
module.exports = {
    renderRegisterPage,
    renderLoginPage,
    renderHomePage,
    renderArticlesPage,
    renderCategoryPage,
    renderArticleBySlugs,
    renderAboutPage,
    renderContactPage,
    renderForgotPasswordPage,
    renderResetPasswordPage,
    renderAccountVerifyInformationPage,
    renderAccountVerifyPage
};
