#!/usr/bin/env node
/******************************************************************************
 * @fileoverview Local Editorial Draft Sync CLI (`article:pull` & `article:push`)
 *
 * Bridges the MySQL `articles.content` column with local gitignored HTML files
 * in `drafts/<slug>.html` using parameterized queries (CWE-89) and strict slug
 * validation (CWE-22):
 *
 *   npm run article:pull -- <slug>   # Downloads `content` from DB to drafts/<slug>.html
 *   npm run article:push -- <slug>   # Uploads drafts/<slug>.html back to `articles.content`
 *****************************************************************************/

const db = require('../src/config/database');
const {
    resolveDraftFilePath,
    readEditorialDraft,
    writeEditorialDraft
} = require('../src/utils/editorialDrafts');

/**
 * Exports an article's `content` HTML from MySQL into `drafts/<slug>.html`.
 *
 * @param {string} slug - Validated article slug.
 */
async function pullArticleDraft(slug) {
    const [rows] = await db.query(
        'SELECT id, title, slug, content FROM articles WHERE slug = ? LIMIT 1',
        [slug]
    );
    const article = rows[0];
    if (!article) {
        console.error(`Error: no article found in database with slug "${slug}".`);
        process.exitCode = 1;
        return;
    }

    const result = await writeEditorialDraft(article.slug, article.content || '');
    console.log(
        `Pulled article #${article.id} ("${article.title}") -> ${result.relativePath} (${result.bytes} bytes).`
    );
}

/**
 * Updates `articles.content` in MySQL from `drafts/<slug>.html`.
 *
 * @param {string} slug - Validated article slug.
 */
async function pushArticleDraft(slug) {
    const draft = await readEditorialDraft(slug);
    if (!draft) {
        console.error(`Error: local draft file "drafts/${slug}.html" was not found.`);
        process.exitCode = 1;
        return;
    }

    if (!draft.content.trim()) {
        console.error(`Error: "drafts/${slug}.html" is empty. Aborting database update.`);
        process.exitCode = 1;
        return;
    }

    const [rows] = await db.query('SELECT id, title FROM articles WHERE slug = ? LIMIT 1', [slug]);
    const article = rows[0];
    if (!article) {
        console.error(`Error: no article found in database with slug "${slug}".`);
        process.exitCode = 1;
        return;
    }

    await db.query('UPDATE articles SET content = ? WHERE id = ?', [draft.content, article.id]);
    const bytes = Buffer.byteLength(draft.content, 'utf8');
    console.log(
        `Updated article #${article.id} ("${article.title}") from ${draft.relativePath} (${bytes} bytes).`
    );
}

/**
 * CLI entrypoint parsing `<pull|push> <slug>`.
 */
async function main() {
    const [command, rawSlug] = process.argv.slice(2);
    if (!['pull', 'push'].includes(command) || !rawSlug) {
        console.error('Usage: node scripts/editorial-draft.js <pull|push> <article-slug>');
        process.exitCode = 1;
        return;
    }

    const resolved = resolveDraftFilePath(rawSlug);
    if (!resolved) {
        console.error(`Error: invalid article slug "${rawSlug}".`);
        process.exitCode = 1;
        return;
    }

    if (command === 'pull') {
        await pullArticleDraft(resolved.slug);
    } else {
        await pushArticleDraft(resolved.slug);
    }
}

main()
    .catch((error) => {
        console.error('Editorial draft sync failed:', error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await db.end().catch(() => {});
    });
