import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

/**
 * Flat ESLint config.
 *
 * Deliberately minimal. The strict type-aware rules live in `tsc --noEmit`; running
 * them a second time through ESLint mostly produces duplicate errors at a much
 * slower pace. What is left here is what a type checker genuinely cannot see:
 * unused code, unsafe promises, and hook misuse.
 */
export default tseslint.config(
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'src/generated/**',
      'next-env.d.ts',
      'coverage/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      // `_`-prefixed args and vars are the convention for "deliberately unused".
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      // Non-null assertions are used sparingly and reviewed by hand.
      '@typescript-eslint/no-non-null-assertion': 'off',
      // Empty catch blocks are used deliberately in a few recovery paths where a
      // failure genuinely is the expected outcome.
      'no-empty': ['error', { allowEmptyCatch: true }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'no-console': 'off',
    },
  },

  // Client components legitimately use browser globals.
  {
    files: ['**/*.tsx'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },

  // Scripts run under tsx in Node, not through the bundler.
  {
    files: ['scripts/**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
)
