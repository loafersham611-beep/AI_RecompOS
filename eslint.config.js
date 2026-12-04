import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'coverage/**', 'node_modules/**', '.vite/**', '.agents/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/ui/**', '../ui/**', 'src/ui/**'],
              message: 'src/domain must remain pure and cannot import from src/ui.',
            },
            {
              group: ['**/storage/**', '../storage/**', 'src/storage/**'],
              message: 'src/domain must remain pure and cannot import from src/storage.',
            },
            {
              group: ['**/ai/**', '../ai/**', 'src/ai/**'],
              message: 'src/domain must remain pure and cannot import from src/ai.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/storage/**/*.{ts,tsx}', 'src/ai/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/ui/**', '../ui/**', 'src/ui/**'],
              message: 'src/storage and src/ai cannot import from src/ui.',
            },
          ],
        },
      ],
    },
  },
);
