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
    // Throwaway browser-check scripts (gitignored).
    ".smoke/**",
  ]),
  {
    // React 19 server actions used with useActionState have a fixed
    // (prevState, formData) signature. When the action does not consume
    // those params (e.g. syncStripePlansAction reads no form data), the
    // underscore prefix is the canonical "intentionally unused" marker
    // and cannot be deleted because the signature is structural.
    rules: {
      // Every window.location navigation in this app is a deliberate FULL
      // page load: after sign-out, after the active shop changes (the cookie
      // the server reads), to start a download, or to leave for Stripe. A
      // client-side router push would keep the old shop's data on screen.
      "@next/next/no-location-assign-relative-destination": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
]);

export default eslintConfig;
