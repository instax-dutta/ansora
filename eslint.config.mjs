import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Netlify writes its build output and local site state here. `netlify
    // build` and `netlify dev` both create it, so it is present in the working
    // tree of anyone who deploys there, and it is generated code.
    ".netlify/**",
  ]),
]);

export default eslintConfig;
