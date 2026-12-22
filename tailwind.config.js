/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        guardian: {
          DEFAULT: "#1f7a5c",
          dark: "#14503c",
          light: "#d8f3e7",
        },
        shadow: {
          DEFAULT: "#6b3fa0",
          dark: "#43296a",
          light: "#e9ddf7",
        },
        parchment: "#f6f1e4",
      },
    },
  },
  plugins: [],
};
