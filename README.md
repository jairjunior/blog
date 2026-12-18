# Site outOfBounds
My personal website: www.outofbounds.com.br

## Useful NPM Scripts

```bash
# Development server (reads everything from MySQL)
npm run dev

# Local editorial preview (reads drafts/<slug>.html with SSE auto-reload; dev-only)
npm run article:pull -- <slug>
npm run dev:editorial
npm run article:push -- <slug>

# Quality gates
npm test
npm run lint
npm run format:check
```
