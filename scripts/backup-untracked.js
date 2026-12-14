/* ************************************************************************** */
/*                   UNTRACKED PROJECT BACKUP SCRIPT                          */
/* ************************************************************************** */
/* Collects git-ignored project files (docs, editorial media, SQL dumps,      */
/* .env, private blocklists, local agent rules), encrypts sensitive files     */
/* individually with GPG AES-256 via stdin passphrase, and bundles everything */
/* into a timestamped ZIP archive saved outside the codebase.                 */
/* ************************************************************************** */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

require('dotenv').config({ quiet: true });

const ARCHIVE_SUFFIX = 'outofbounds-docs-backup.zip';

const EXCLUDED_DIR_PREFIXES = ['node_modules/', 'logs/', 'tmp/'];
const EXCLUDED_BASENAMES = new Set(['.DS_Store', 'Thumbs.db']);

const SENSITIVE_EXTENSIONS = new Set(['.sql', '.dump', '.bak', '.pem', '.key', '.p12', '.pfx']);

/**
 * Normalizes a relative path to POSIX forward slashes without a leading `./`.
 *
 * @param {string} relPath - Relative file path.
 * @returns {string} Normalized relative path.
 */
function normalizeRelPath(relPath) {
    return String(relPath).replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Formats a Date into `YYYY-MM-DD-HH-MM` in local time for chronological sorting.
 *
 * @param {Date} [date=new Date()] - Reference timestamp.
 * @returns {string} Formatted local timestamp.
 */
function formatBackupTimestamp(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const year = date.getFullYear();
    const month = pad(date.getMonth() + 1);
    const day = pad(date.getDate());
    const hours = pad(date.getHours());
    const minutes = pad(date.getMinutes());
    return `${year}-${month}-${day}-${hours}-${minutes}`;
}

/**
 * Builds the canonical timestamped archive filename.
 *
 * @param {Date} [date=new Date()] - Reference timestamp.
 * @returns {string} Filename in `YYYY-MM-DD-HH-MM-outofbounds-docs-backup.zip` format.
 */
function buildArchiveFilename(date = new Date()) {
    return `${formatBackupTimestamp(date)}-${ARCHIVE_SUFFIX}`;
}

/**
 * Determines whether a git-ignored relative path must be excluded from backups
 * (dependencies, transient logs, temp files, OS metadata).
 *
 * @param {string} relPath - Relative path from repository root.
 * @returns {boolean} True when the file should be skipped.
 */
function isExcludedPath(relPath) {
    const normalized = normalizeRelPath(relPath);
    if (!normalized) return true;

    for (const prefix of EXCLUDED_DIR_PREFIXES) {
        if (normalized === prefix.slice(0, -1) || normalized.startsWith(prefix)) {
            return true;
        }
    }

    const base = path.posix.basename(normalized);
    if (EXCLUDED_BASENAMES.has(base)) return true;
    if (base.endsWith('.log')) return true;

    return false;
}

/**
 * Determines whether a file contains secrets, database dumps/PII, or private
 * moderation blocklists and must be individually encrypted with GPG AES-256
 * inside the ZIP archive.
 *
 * @param {string} relPath - Relative path from repository root.
 * @returns {boolean} True when the file must be encrypted as `<file>.gpg`.
 */
function isSensitiveFile(relPath) {
    const normalized = normalizeRelPath(relPath);
    const base = path.posix.basename(normalized);
    const lowerBase = base.toLowerCase();

    if (lowerBase === '.env') return true;
    if (lowerBase.startsWith('.env.') && lowerBase !== '.env.example') return true;

    if (/^comment-(block|black)list.*\.txt$/i.test(base)) return true;

    const ext = path.posix.extname(lowerBase);
    if (SENSITIVE_EXTENSIONS.has(ext)) return true;

    return false;
}

/**
 * Generates a PT-BR restore guide embedded at the root of each backup ZIP.
 *
 * @param {object} params - Metadata for the generated backup.
 * @param {string} params.archiveName - Final ZIP filename.
 * @param {string} params.createdAtIso - ISO-8601 creation timestamp.
 * @param {string[]} params.encryptedFiles - Relative paths of `.gpg` entries inside the ZIP.
 * @returns {string} Plain-text instructions file content.
 */
function buildRestoreInstructions({ archiveName, createdAtIso, encryptedFiles }) {
    const lines = [
        '========================================================================',
        'outOfBounds — Instrucoes de Restauracao do Backup',
        '========================================================================',
        `Arquivo: ${archiveName}`,
        `Gerado em: ${createdAtIso}`,
        '',
        'Os arquivos de documentacao, imagens e configuracoes nao sensiveis',
        'estao em aberto neste ZIP. Apenas os arquivos sensiveis (.env, dumps',
        '.sql e blocklist de comentarios) foram criptografados individualmente',
        'com GPG simetrico (AES-256 / SHA-512) com extensao .gpg.',
        '',
        '1) Descriptografar UM arquivo especifico (Linux / macOS / Windows com GPG):',
        '   gpg -d caminho/do/arquivo.gpg > caminho/do/arquivo',
        '',
        '   Exemplos:',
        '   gpg -d .env.gpg > .env',
        '   gpg -d backups/meu-dump.sql.gpg > backups/meu-dump.sql',
        '   gpg -d config/comment-blocklist.txt.gpg > config/comment-blocklist.txt',
        '',
        '2) Descriptografar TODOS os arquivos .gpg extraidos de uma vez (bash):',
        '   find . -type f -name "*.gpg" -exec sh -c \'gpg -d "$1" > "${1%.gpg}"\' _ {} \\;',
        '',
        `Arquivos criptografados neste backup (${encryptedFiles.length}):`
    ];

    if (encryptedFiles.length === 0) {
        lines.push('   (nenhum arquivo sensivel encontrado neste backup)');
    } else {
        for (const file of encryptedFiles) {
            lines.push(`   - ${file}`);
        }
    }

    lines.push('');
    return lines.join('\n');
}

/**
 * Discovers all git-ignored regular files in the repository, excluding
 * `node_modules/`, transient logs, and temp files.
 *
 * @param {string} repoRoot - Absolute repository root path.
 * @returns {string[]} Sorted list of normalized relative file paths.
 */
function collectIgnoredFiles(repoRoot) {
    const raw = execFileSync(
        'git',
        ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'],
        { cwd: repoRoot, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }
    );

    const candidates = raw.split('\0').filter(Boolean).map(normalizeRelPath);
    const files = [];

    for (const relPath of candidates) {
        if (isExcludedPath(relPath)) continue;
        const absPath = path.join(repoRoot, relPath);
        try {
            const stat = fs.lstatSync(absPath);
            if (stat.isFile()) {
                files.push(relPath);
            }
        } catch {
            // Skip vanished or unreadable paths safely
        }
    }

    return files.sort();
}

/**
 * Encrypts a single file using symmetric GPG AES-256, passing the passphrase
 * strictly over stdin (`--passphrase-fd 0`) so it never appears in process args.
 * Uses an isolated temporary GPG homedir when provided so symmetric encryption
 * never touches `~/.gnupg` or caches the passphrase in the global `gpg-agent`.
 *
 * @param {string} srcPath - Source plaintext file path.
 * @param {string} destPath - Output `.gpg` file path.
 * @param {string} passphrase - User-supplied encryption passphrase.
 * @param {string} [homedir] - Optional isolated GPG home directory (`0700`).
 */
function encryptFileWithGpg(srcPath, destPath, passphrase, homedir) {
    const args = [];
    if (homedir) {
        args.push('--homedir', homedir);
    }
    args.push(
        '--batch',
        '--yes',
        '--pinentry-mode',
        'loopback',
        '--passphrase-fd',
        '0',
        '--symmetric',
        '--cipher-algo',
        'AES256',
        '--s2k-digest-algo',
        'SHA512',
        '--output',
        destPath,
        srcPath
    );

    const result = spawnSync('gpg', args, {
        input: `${passphrase}\n`,
        encoding: 'utf8'
    });

    if (result.error) {
        throw new Error(`Falha ao executar gpg: ${result.error.message}`);
    }
    if (result.status !== 0) {
        throw new Error(`GPG retornou erro (${result.status}): ${(result.stderr || '').trim()}`);
    }
}

/**
 * Formats byte counts into a concise human-readable string.
 *
 * @param {number} bytes - File size in bytes.
 * @returns {string} Formatted size (e.g., `1.42 MB`).
 */
function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Stages files (encrypting sensitive ones with GPG AES-256), embeds
 * `RESTORE-INSTRUCTIONS.txt`, zips into `outputDir`, and cleans up staging.
 *
 * @param {object} options - Backup execution parameters.
 * @param {string} options.repoRoot - Absolute repository root path.
 * @param {string} options.outputDir - Destination directory for the `.zip` archive.
 * @param {string} [options.passphrase=''] - Passphrase for sensitive `.gpg` files.
 * @param {string[]} [options.files] - Explicit relative file list (defaults to Git discovery).
 * @param {Date} [options.now=new Date()] - Timestamp used for archive naming.
 * @returns {{ archivePath: string, archiveName: string, totalFiles: number, encryptedFiles: string[], sizeBytes: number }}
 */
function createBackupArchive({
    repoRoot,
    outputDir,
    passphrase = '',
    files = collectIgnoredFiles(repoRoot),
    now = new Date()
}) {
    if (!files.length) {
        throw new Error('Nenhum arquivo nao versionado elegivel encontrado para backup.');
    }

    const sensitiveFiles = files.filter(isSensitiveFile);
    if (sensitiveFiles.length > 0 && !passphrase) {
        throw new Error('Uma senha e obrigatoria para criptografar arquivos sensiveis.');
    }

    const archiveName = buildArchiveFilename(now);
    const archivePath = path.join(outputDir, archiveName);
    const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oob-backup-'));
    const gpgHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oob-gnupg-'));
    fs.chmodSync(gpgHomeDir, 0o700);

    try {
        const encryptedEntries = [];

        for (const relPath of files) {
            const srcPath = path.join(repoRoot, relPath);
            if (isSensitiveFile(relPath)) {
                const gpgRelPath = `${relPath}.gpg`;
                const destPath = path.join(stagingDir, gpgRelPath);
                fs.mkdirSync(path.dirname(destPath), { recursive: true });
                encryptFileWithGpg(srcPath, destPath, passphrase, gpgHomeDir);
                encryptedEntries.push(gpgRelPath);
            } else {
                const destPath = path.join(stagingDir, relPath);
                fs.mkdirSync(path.dirname(destPath), { recursive: true });
                fs.copyFileSync(srcPath, destPath);
            }
        }

        const instructions = buildRestoreInstructions({
            archiveName,
            createdAtIso: now.toISOString(),
            encryptedFiles: encryptedEntries
        });
        fs.writeFileSync(path.join(stagingDir, 'RESTORE-INSTRUCTIONS.txt'), instructions, 'utf8');

        fs.mkdirSync(outputDir, { recursive: true });
        if (fs.existsSync(archivePath)) {
            fs.unlinkSync(archivePath);
        }

        const zipResult = spawnSync('zip', ['-r', '-q', archivePath, '.'], {
            cwd: stagingDir,
            encoding: 'utf8'
        });

        if (zipResult.error) {
            throw new Error(`Falha ao executar zip: ${zipResult.error.message}`);
        }
        if (zipResult.status !== 0) {
            throw new Error(
                `zip retornou erro (${zipResult.status}): ${(zipResult.stderr || '').trim()}`
            );
        }

        const { size: sizeBytes } = fs.statSync(archivePath);
        return {
            archivePath,
            archiveName,
            totalFiles: files.length,
            encryptedFiles: encryptedEntries,
            sizeBytes
        };
    } finally {
        fs.rmSync(stagingDir, { recursive: true, force: true });
        fs.rmSync(gpgHomeDir, { recursive: true, force: true });
    }
}

/**
 * Prompts for a single masked line on TTY stdin without echoing characters.
 *
 * @param {string} promptText - Prompt displayed to the user.
 * @returns {Promise<string>} Entered secret string.
 */
function promptMaskedLine(promptText) {
    return new Promise((resolve, reject) => {
        if (!process.stdin.isTTY) {
            reject(
                new Error('Terminal interativo (TTY) obrigatorio para informar a senha do GPG.')
            );
            return;
        }

        process.stdout.write(promptText);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding('utf8');

        let value = '';

        const cleanup = () => {
            process.stdin.setRawMode(false);
            process.stdin.pause();
            process.stdin.removeListener('data', onData);
        };

        const onData = (chunk) => {
            for (const ch of chunk) {
                if (ch === '\u0003') {
                    // Ctrl+C
                    cleanup();
                    process.stdout.write('\n');
                    reject(new Error('Operacao cancelada pelo usuario.'));
                    return;
                }
                if (ch === '\r' || ch === '\n') {
                    cleanup();
                    process.stdout.write('\n');
                    resolve(value);
                    return;
                }
                if (ch === '\u007f' || ch === '\b') {
                    value = value.slice(0, -1);
                } else {
                    value += ch;
                }
            }
        };

        process.stdin.on('data', onData);
    });
}

/**
 * Prompts twice for a passphrase and ensures both entries match and are non-empty.
 *
 * @returns {Promise<string>} Confirmed passphrase.
 */
async function promptConfirmedPassphrase() {
    const first = await promptMaskedLine('Digite a senha para criptografar arquivos sensiveis: ');
    if (!first) {
        throw new Error('A senha nao pode ficar vazia.');
    }
    const second = await promptMaskedLine('Confirme a senha: ');
    if (first !== second) {
        throw new Error('As senhas digitadas nao coincidem. Tente novamente.');
    }
    return first;
}

/**
 * CLI entry point for `npm run backup-docs`.
 */
async function main() {
    const repoRoot = path.resolve(__dirname, '..');
    const defaultOutputDir = path.resolve(repoRoot, '..', 'backups', 'docs');
    const outputDir = process.env.BACKUP_DIR
        ? path.resolve(process.env.BACKUP_DIR)
        : defaultOutputDir;

    const files = collectIgnoredFiles(repoRoot);
    const sensitiveCount = files.filter(isSensitiveFile).length;

    console.log(`\n📦 outOfBounds — Backup de arquivos nao versionados`);
    console.log(
        `   Arquivos encontrados: ${files.length} (${sensitiveCount} sensiveis via GPG AES-256)`
    );
    console.log(`   Destino: ${outputDir}\n`);

    let passphrase = '';
    if (sensitiveCount > 0) {
        passphrase = await promptConfirmedPassphrase();
    }

    const result = createBackupArchive({ repoRoot, outputDir, passphrase, files });

    console.log('\n✅ Backup concluido com sucesso!');
    console.log(`   Arquivo: ${result.archivePath}`);
    console.log(`   Tamanho: ${formatBytes(result.sizeBytes)}`);
    console.log(
        `   Conteudo: ${result.totalFiles} arquivo(s) (${result.encryptedFiles.length} criptografado(s) com GPG AES-256) + RESTORE-INSTRUCTIONS.txt`
    );

    if (result.encryptedFiles.length > 0) {
        console.log('\n🔐 Para descriptografar um arquivo apos extrair o ZIP:');
        console.log('   gpg -d <arquivo>.gpg > <arquivo>');
        console.log(
            '   (Instrucoes completas tambem salvas em RESTORE-INSTRUCTIONS.txt dentro do ZIP)\n'
        );
    }
}

if (require.main === module) {
    main().catch((error) => {
        console.error(`\n❌ Erro no backup: ${error.message}\n`);
        process.exit(1);
    });
}

module.exports = {
    formatBackupTimestamp,
    buildArchiveFilename,
    isExcludedPath,
    isSensitiveFile,
    buildRestoreInstructions,
    collectIgnoredFiles,
    encryptFileWithGpg,
    createBackupArchive
};
