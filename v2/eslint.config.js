import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/src-tauri/target/**",
      "**/src-tauri/gen/**",
      "apps/desktop/src-tauri/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-restricted-globals": [
        "error",
        {
          name: "confirm",
          message: "Use an in-app modal. Native dialogs are unreliable in the desktop WebView.",
        },
        {
          name: "alert",
          message: "Use an in-app modal. Native dialogs are unreliable in the desktop WebView.",
        },
        {
          name: "prompt",
          message: "Use an in-app field. Native dialogs are unreliable in the desktop WebView.",
        },
      ],
      "no-restricted-properties": [
        "error",
        { object: "window", property: "confirm", message: "Use an in-app modal." },
        { object: "window", property: "alert", message: "Use an in-app modal." },
        { object: "window", property: "prompt", message: "Use an in-app field." },
        { object: "globalThis", property: "confirm", message: "Use an in-app modal." },
        { object: "globalThis", property: "alert", message: "Use an in-app modal." },
        { object: "globalThis", property: "prompt", message: "Use an in-app field." },
        { object: "self", property: "confirm", message: "Use an in-app modal." },
        { object: "self", property: "alert", message: "Use an in-app modal." },
        { object: "self", property: "prompt", message: "Use an in-app field." },
      ],
    },
  },
);
