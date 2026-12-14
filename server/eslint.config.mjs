import tseslint from 'typescript-eslint';

export default [
  {ignores: ['**/dist/**']},
  ...tseslint.configs.recommended,
  {rules: {'@typescript-eslint/no-unused-vars': ['error', {ignoreRestSiblings: true}]}},
];
