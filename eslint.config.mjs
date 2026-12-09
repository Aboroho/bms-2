import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import nextPlugin from "@next/eslint-plugin-next";
import reactPlugin from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";

export default [
  { ignores: [".next/**", "node_modules/**", "src/generated/**", "coverage/**", "next-env.d.ts"] },
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs}"],
    languageOptions: { parser: tsParser, parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } }, globals: { ...Object.fromEntries(["console","process","window","document","localStorage","crypto","fetch","Request","Response","URL","setTimeout","clearTimeout"].map((name)=>[name,"readonly"])) } },
    plugins: { "@typescript-eslint": tsPlugin, "@next/next": nextPlugin, react: reactPlugin, "react-hooks": reactHooks },
    settings: { react: { version: "detect" } },
    rules: { ...tsPlugin.configs.recommended.rules, ...nextPlugin.configs.recommended.rules, ...reactPlugin.configs.recommended.rules, ...reactHooks.configs.recommended.rules, "no-undef": "off", "no-unused-vars": "off", "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }], "react/react-in-jsx-scope": "off", "react/prop-types": "off", "react-hooks/set-state-in-effect": "off", "react-hooks/exhaustive-deps": "off" }
  }
];
