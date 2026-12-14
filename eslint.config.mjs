import js from '@eslint/js';
import globals from 'globals';
import eslintConfigPrettier from 'eslint-config-prettier';

/**
 * ESLint Flat Configuration for outOfBounds.
 * Separates backend CommonJS (Node.js) and frontend ES Modules (browser)
 * while disabling formatting rules handled by Prettier.
 */
export default [
    {
        ignores: ['node_modules/**', 'docs/**', '.agents/**', '**/*-bkp.*']
    },

    js.configs.recommended,

    // Backend CommonJS files (Node.js / Express), CLI scripts, and automated tests
    {
        files: ['app.js', 'src/**/*.js', 'scripts/**/*.js', 'tests/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'commonjs',
            globals: {
                ...globals.node
            }
        }
    },

    // Frontend ES Modules (browser)
    {
        files: ['public/js/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                confetti: 'readonly'
            }
        }
    },

    // Editorial article Web Components (classic browser scripts)
    {
        files: ['public/content/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'script',
            globals: {
                ...globals.browser
            }
        }
    },

    // ESLint configuration file itself
    {
        files: ['eslint.config.mjs'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.node
            }
        }
    },

    // Shared engineering & security rules aligned with code-review-guidelines.md
    {
        rules: {
            'no-unused-vars': [
                'warn',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    caughtErrorsIgnorePattern: '^_'
                }
            ],
            'no-var': 'error',
            'prefer-const': 'error',
            eqeqeq: ['error', 'always'],
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
            'no-script-url': 'error',
            'no-empty': 'error'
        }
    },

    // Disable ESLint stylistic rules that conflict with Prettier
    eslintConfigPrettier
];
