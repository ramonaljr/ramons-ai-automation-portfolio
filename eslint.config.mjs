import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'
import stylistic from '@stylistic/eslint-plugin'
import prettier from 'eslint-config-prettier/flat'

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'node_modules/',
    'dist/',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'eslint.config.mjs',
    '**/*.css',

    // Local state and generated output, all git-ignored: worktrees, tool
    // caches, run logs and the dashboard's plaintext source.
    '.claude/**',
    '.agents/**',
    '.playwright-mcp/**',
    '**/runs/**',
    'dashboard-src/**',

    // Storify film sources: browser-script fragments that build.js stitches
    // into one inline <script> (engine-core opens an IIFE engine-run closes),
    // so they cannot parse alone, and the app's TS/React rules do not apply.
    'docs/storify-films/**',

    // Process-diagram builder: a plain Node script that writes the card and
    // dialog SVGs, outside the app, so the app's TS/React rules do not apply.
    'docs/process-diagrams/**',

    // Stageshow's kit, vendored as published (MIT, see its LICENSE). Kept
    // byte-for-byte so it can be updated from upstream, so the app's
    // React Compiler and style rules are not applied to it.
    'src/components/stageshow/kit/**'
  ]),
  {
    // The file types eslint-config-next loads its plugins for. Without this, a
    // .cjs file makes ESLint stop on "could not find plugin".
    files: ['**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    rules: {
      'react/display-name': 'off',
      'react/no-children-prop': 'off',
      '@next/next/no-img-element': 'off',
      '@next/next/no-html-link-for-pages': 'off',
      '@next/next/no-page-custom-font': 'off',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'error',
      '@typescript-eslint/no-non-null-assertion': 'off'
    },
    settings: {
      react: {
        version: 'detect'
      },
      'import/parsers': {
        '@typescript-eslint/parser': ['.ts', '.tsx']
      },
      'import/resolver': {
        node: {},
        typescript: {
          project: './tsconfig.json'
        }
      }
    }
  },
  {
    // Spacing and import order, for the app and its tests. The plain Node
    // scripts in scripts/, integrations/ and docs/ keep their compact style.
    files: ['*.{mjs,ts}', '{src,tests,e2e}/**/*.{js,jsx,mjs,ts,tsx,mts,cts}'],
    plugins: {
      '@stylistic': stylistic
    },
    rules: {
      '@stylistic/lines-around-comment': [
        'error',
        {
          beforeBlockComment: true,
          beforeLineComment: true,
          allowBlockStart: true,
          allowObjectStart: true,
          allowArrayStart: true
        }
      ],
      '@stylistic/padding-line-between-statements': [
        'error',
        {
          blankLine: 'any',
          prev: 'export',
          next: 'export'
        },
        {
          blankLine: 'always',
          prev: ['const', 'let', 'var'],
          next: '*'
        },
        {
          blankLine: 'any',
          prev: ['const', 'let', 'var'],
          next: ['const', 'let', 'var']
        },
        {
          blankLine: 'always',
          prev: '*',
          next: ['function', 'multiline-const', 'multiline-block-like']
        },
        {
          blankLine: 'always',
          prev: ['function', 'multiline-const', 'multiline-block-like'],
          next: '*'
        },
        {
          blankLine: 'always',
          prev: '*',
          next: 'return'
        }
      ],
      'import/newline-after-import': [
        'error',
        {
          count: 1
        }
      ],
      'import/order': [
        'error',
        {
          groups: ['builtin', 'external', ['internal', 'parent', 'sibling', 'index'], ['object', 'unknown']],
          pathGroups: [
            {
              pattern: 'react',
              group: 'external',
              position: 'before'
            },
            {
              pattern: 'next/** | next',
              group: 'external',
              position: 'before'
            },
            {
              pattern: '~/**',
              group: 'external',
              position: 'before'
            },
            {
              pattern: '@/**',
              group: 'internal'
            }
          ],
          pathGroupsExcludedImportTypes: ['react', 'type'],
          'newlines-between': 'always-and-inside-groups'
        }
      ]
    }
  },
  {
    // Node scripts and n8n Code node tests, written as CommonJS.
    files: ['docs/**/*.js'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off'
    }
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-var-requires': 'off'
    }
  }
])

export default eslintConfig
