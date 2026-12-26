import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import nextPlugin from '@next/eslint-plugin-next';

const nextRules = { ...nextPlugin.configs.recommended.rules };

export default [{
  plugins: { '@next/next': nextPlugin },
  rules: nextRules,
}, {
  files: ['**/*.{ts,tsx}'],
  languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true }, sourceType: 'module' } },
  plugins: { '@typescript-eslint': tsPlugin, '@next/next': nextPlugin },
  rules: { ...tsPlugin.configs.recommended.rules, ...nextRules, '@typescript-eslint/no-explicit-any': 'off' },
}, { ignores: ['.next/**', 'node_modules/**', 'next-env.d.ts'] }];
