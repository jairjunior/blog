/******************************************************************************
 * @fileoverview Unit Tests for `src/utils/lexicalFilter.js`
 *
 * Uses synthetic test terms (zero profanity stored in version control) to verify:
 * - Case and Unicode diacritic folding (NFD)
 * - Basic leetspeak decoding and stretched-character evasion handling
 * - Whole-word and exact-phrase boundaries (preventing Scunthorpe false positives)
 * - File loading with comments/blank lines and resilient fail-open on missing files
 *****************************************************************************/

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    compileBlocklist,
    loadBlocklistFromFile,
    setBlocklistTerms,
    containsBlockedTerms
} = require('../../src/utils/lexicalFilter');

describe('lexicalFilter.js — Private Blocklist & Obfuscation Detection', () => {
    afterEach(() => {
        setBlocklistTerms(null);
    });

    it('matches exact single words regardless of case, punctuation, and Unicode accents', () => {
        const blocklist = compileBlocklist(['palavrao', 'ofensa']);

        assert.equal(containsBlockedTerms('Isso é um PALAVRÃO!', blocklist), true);
        assert.equal(containsBlockedTerms('Que (ofênsa) desnecessária.', blocklist), true);
        assert.equal(containsBlockedTerms('Excelente explicação sobre Node.js!', blocklist), false);
    });

    it('catches leetspeak and stretched-character evasions without harming normal words', () => {
        const blocklist = compileBlocklist(['termo', 'barro', 'badtoken']);

        assert.equal(containsBlockedTerms('t3rm0 bloqueado aqui', blocklist), true);
        assert.equal(containsBlockedTerms('termoooooo demais', blocklist), true);
        assert.equal(containsBlockedTerms('barrrro esticado', blocklist), true);
        assert.equal(containsBlockedTerms('b@dt0ken disfarçado', blocklist), true);
    });

    it('enforces whole-word boundaries to avoid Scunthorpe false positives in technical text', () => {
        const blocklist = compileBlocklist(['ass', 'cum', 'bad']);

        // Exact blocked tokens must trigger
        assert.equal(containsBlockedTerms('word ass here', blocklist), true);
        assert.equal(containsBlockedTerms('that was bad!', blocklist), true);

        // Technical / normal words containing blocked substrings must NOT trigger
        assert.equal(
            containsBlockedTerms(
                'Documentação de class, password, as funções, cúmulo, badge e callback.',
                blocklist
            ),
            false
        );
    });

    it('matches multi-word phrases only when tokens appear in exact adjacent order', () => {
        const blocklist = compileBlocklist(['compre seguidores', 'renda extra garantida']);

        assert.equal(
            containsBlockedTerms('Acesse já e compre seguidores baratos!', blocklist),
            true
        );
        assert.equal(containsBlockedTerms('R3nda extraaa garantida hoje', blocklist), true);
        assert.equal(
            containsBlockedTerms('Seguidores que compre livros técnicos', blocklist),
            false
        );
        assert.equal(containsBlockedTerms('Compre café para programar melhor', blocklist), false);
    });

    it('loads blocklist terms from a plain-text file ignoring comments and fails open if missing', () => {
        const missingList = loadBlocklistFromFile('nonexistent-dir/missing-blocklist.txt');
        assert.equal(missingList.words.size, 0);
        assert.equal(missingList.phrases.length, 0);

        const tmpFile = path.join(os.tmpdir(), `outofbounds-blocklist-${Date.now()}.txt`);
        fs.writeFileSync(
            tmpFile,
            '# Header comment\n\n  termoalpha  \nfrase bloqueada\n# trailing comment\n',
            'utf8'
        );

        try {
            const loaded = loadBlocklistFromFile(tmpFile);
            assert.equal(containsBlockedTerms('contém termoalpha', loaded), true);
            assert.equal(containsBlockedTerms('uma frase bloqueada aqui', loaded), true);
            assert.equal(containsBlockedTerms('header comment texto limpo', loaded), false);
        } finally {
            fs.unlinkSync(tmpFile);
        }
    });

    it('supports runtime injection via setBlocklistTerms() and safely handles empty inputs', () => {
        setBlocklistTerms(['proibido']);

        assert.equal(containsBlockedTerms(''), false);
        assert.equal(containsBlockedTerms('   '), false);
        assert.equal(containsBlockedTerms(null), false);
        assert.equal(containsBlockedTerms('texto proibido'), true);

        setBlocklistTerms(null);
        assert.equal(containsBlockedTerms('texto proibido'), false);
    });
});
