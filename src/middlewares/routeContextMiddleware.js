/******************************************************************************
 * Middleware que gera o contexto de rotas para cada requisição.
 * Essas variáveis serão utilizadas pelo EJS para renderizar as views.
 *****************************************************************************/
module.exports = (req, res, next) => {
  const currentPath = req.path;

  res.locals.currentPath = currentPath;
  res.locals.isHomePage = currentPath === '/';

  next();
}