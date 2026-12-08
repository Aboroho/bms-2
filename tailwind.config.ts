import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#18211f",
        forest: "#214b3c",
        sand: "#f5f1e9",
      },
    },
  },
  plugins: [],
};

export default config;
