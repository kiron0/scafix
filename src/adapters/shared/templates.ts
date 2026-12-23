export type ProjectFiles = Record<string, string>;

export const ESLINT_PACKAGES = ['eslint', '@eslint/js', 'globals'];
export const TYPESCRIPT_ESLINT_PACKAGES = [...ESLINT_PACKAGES, 'typescript-eslint', 'jiti'];

export function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function createEslintFiles(typescript: boolean): ProjectFiles {
  const config = `import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
${typescript ? "import tseslint from 'typescript-eslint';\n" : ''}
export default defineConfig([
  globalIgnores(['dist', 'coverage']),
  js.configs.recommended,
${typescript ? '  tseslint.configs.recommended,\n' : ''}  { languageOptions: { globals: globals.node } },
]);
`;

  return { [`eslint.config.${typescript ? 'ts' : 'js'}`]: config };
}

export function createPrettierFiles(): ProjectFiles {
  return {
    '.prettierrc': toJson({ singleQuote: true, printWidth: 100 }),
    '.prettierignore': 'dist\ncoverage\npackage-lock.json\npnpm-lock.yaml\nyarn.lock\nbun.lock\n',
  };
}
