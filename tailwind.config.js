/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#08090d',
        surface: '#11131a',
        card: '#161923',
        crimson: '#e50914',
      },
    },
  },
  plugins: [],
};
