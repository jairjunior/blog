/* ************************************************************************** */
/*                   UNTRACKED BACKUP SCRIPT UNIT TESTS                       */
/* ************************************************************************** */
/* Verifies timestamp naming, exclusion filters, sensitive file encryption    */
/* rules (.env, .sql, comment-blocklist.txt), restore instructions, and       */
/* end-to-end GPG AES-256 + ZIP archive generation and decryption.            */
/* ************************************************************************** */

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
    formatBackupTimestamp,
    buildArchiveFilename,
    isExcludedPath,
    isSensitiveFile,
    buildRestoreInstructions,
    createBackupArchive
} = require('../../scripts/backup-untracked');

describe('backup-untracked.js — Selective GPG + ZIP Backup Script', () => {
    it('formats local timestamps and archive filenames in chronological YYYY-MM-DD-HH-MM order', () => {
        const sampleDate = new Date(2026, 11, 14, 9, 5, 0);
        assert.equal(formatBackupTimestamp(sampleDate), '2026-12-14-09-05');
        assert.equal(
            buildArchiveFilename(sampleDate),
            '2026-12-14-09-05-outofbounds-docs-backup.zip'
        );
    });

    it('excludes node_modules, transient logs, tmp, and OS metadata while keeping backups/ and docs/', () => {
        assert.equal(isExcludedPath('node_modules/express/index.js'), true);
        assert.equal(isExcludedPath('logs/app.log'), true);
        assert.equal(isExcludedPath('tmp/cache.json'), true);
        assert.equal(isExcludedPath('npm-debug.log'), true);
        assert.equal(isExcludedPath('docs/.DS_Store'), true);

        assert.equal(isExcludedPath('backups/dump.sql'), false);
        assert.equal(isExcludedPath('docs/todo.md'), false);
        assert.equal(isExcludedPath('.env'), false);
        assert.equal(isExcludedPath('config/comment-blocklist.txt'), false);
        assert.equal(isExcludedPath('public/content/ES-01-stack-e-heap/cover.webp'), false);
    });

    it('classifies .env, .sql dumps, keys, and comment-blocklist/blacklist files as sensitive', () => {
        assert.equal(isSensitiveFile('.env'), true);
        assert.equal(isSensitiveFile('.env.production'), true);
        assert.equal(isSensitiveFile('backups/2026-12-14-outofbounds.sql'), true);
        assert.equal(isSensitiveFile('backups/db.dump'), true);
        assert.equal(isSensitiveFile('config/comment-blocklist.txt'), true);
        assert.equal(isSensitiveFile('config/comment-blacklist.txt'), true);
        assert.equal(isSensitiveFile('certs/private.key'), true);
        assert.equal(isSensitiveFile('certs/fullchain.pem'), true);

        assert.equal(isSensitiveFile('.env.example'), false);
        assert.equal(isSensitiveFile('docs/todo.md'), false);
        assert.equal(isSensitiveFile('public/content/ES-01-stack-e-heap/cover.webp'), false);
        assert.equal(isSensitiveFile('.agents/rules/release-workflow.md'), false);
    });

    it('generates restore instructions listing decryption commands and encrypted entries', () => {
        const text = buildRestoreInstructions({
            archiveName: '2026-12-14-15-40-outofbounds-docs-backup.zip',
            createdAtIso: '2026-12-14T18:40:00.000Z',
            encryptedFiles: ['.env.gpg', 'backups/dump.sql.gpg', 'config/comment-blocklist.txt.gpg']
        });

        assert.match(text, /2026-12-14-15-40-outofbounds-docs-backup\.zip/);
        assert.match(text, /gpg -d/);
        assert.match(text, /\.env\.gpg/);
        assert.match(text, /backups\/dump\.sql\.gpg/);
        assert.match(text, /config\/comment-blocklist\.txt\.gpg/);
    });

    it('creates a ZIP with plaintext docs, GPG-encrypted sensitive files, and verifiable decryption', () => {
        const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oob-backup-test-'));
        const fakeRepo = path.join(workDir, 'repo');
        const outputDir = path.join(workDir, 'backups', 'docs');
        const extractDir = path.join(workDir, 'extracted');

        try {
            fs.mkdirSync(path.join(fakeRepo, 'docs'), { recursive: true });
            fs.mkdirSync(path.join(fakeRepo, 'backups'), { recursive: true });
            fs.mkdirSync(path.join(fakeRepo, 'config'), { recursive: true });

            const envSecret = 'JWT_SECRET=super-secret-value-123\n';
            const sqlDump = 'CREATE TABLE test (id INT);\n';
            const blocklist = 'termo-proibido\n';
            const docNote = '# Nota interna\n';

            fs.writeFileSync(path.join(fakeRepo, '.env'), envSecret);
            fs.writeFileSync(path.join(fakeRepo, 'backups', 'dump.sql'), sqlDump);
            fs.writeFileSync(path.join(fakeRepo, 'config', 'comment-blocklist.txt'), blocklist);
            fs.writeFileSync(path.join(fakeRepo, 'docs', 'note.md'), docNote);

            const passphrase = 'TestBackupPassword!2026';
            const fixedDate = new Date(2026, 11, 14, 15, 45, 0);

            const result = createBackupArchive({
                repoRoot: fakeRepo,
                outputDir,
                passphrase,
                files: ['.env', 'backups/dump.sql', 'config/comment-blocklist.txt', 'docs/note.md'],
                now: fixedDate
            });

            assert.equal(result.archiveName, '2026-12-14-15-45-outofbounds-docs-backup.zip');
            assert.equal(fs.existsSync(result.archivePath), true);
            assert.equal(result.totalFiles, 4);
            assert.deepEqual(result.encryptedFiles.sort(), [
                '.env.gpg',
                'backups/dump.sql.gpg',
                'config/comment-blocklist.txt.gpg'
            ]);

            // Extract archive to verify plaintext vs encrypted contents
            fs.mkdirSync(extractDir, { recursive: true });
            const unzipRes = spawnSync('unzip', ['-q', result.archivePath, '-d', extractDir], {
                encoding: 'utf8'
            });
            assert.equal(unzipRes.status, 0, unzipRes.stderr);

            // Plaintext docs and RESTORE-INSTRUCTIONS.txt exist in the open
            assert.equal(
                fs.readFileSync(path.join(extractDir, 'docs', 'note.md'), 'utf8'),
                docNote
            );
            assert.equal(fs.existsSync(path.join(extractDir, 'RESTORE-INSTRUCTIONS.txt')), true);

            // Sensitive files exist ONLY as .gpg (never plaintext)
            assert.equal(fs.existsSync(path.join(extractDir, '.env')), false);
            assert.equal(fs.existsSync(path.join(extractDir, 'backups', 'dump.sql')), false);
            assert.equal(
                fs.existsSync(path.join(extractDir, 'config', 'comment-blocklist.txt')),
                false
            );
            assert.equal(fs.existsSync(path.join(extractDir, '.env.gpg')), true);
            assert.equal(fs.existsSync(path.join(extractDir, 'backups', 'dump.sql.gpg')), true);
            assert.equal(
                fs.existsSync(path.join(extractDir, 'config', 'comment-blocklist.txt.gpg')),
                true
            );

            // Verify GPG AES-256 decryption recovers exact original .env content
            const testGpgHome = path.join(workDir, 'gnupg');
            fs.mkdirSync(testGpgHome, { mode: 0o700 });
            const decryptRes = spawnSync(
                'gpg',
                [
                    '--homedir',
                    testGpgHome,
                    '--batch',
                    '--yes',
                    '--pinentry-mode',
                    'loopback',
                    '--passphrase-fd',
                    '0',
                    '-d',
                    path.join(extractDir, '.env.gpg')
                ],
                { input: `${passphrase}\n`, encoding: 'utf8' }
            );
            assert.equal(decryptRes.status, 0, decryptRes.stderr);
            assert.equal(decryptRes.stdout, envSecret);
        } finally {
            fs.rmSync(workDir, { recursive: true, force: true });
        }
    });
});
