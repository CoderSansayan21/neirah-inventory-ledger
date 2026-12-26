import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { ink: '#172033', mist: '#f4f7fb', teal: '#0f766e', coral: '#e76f51' },
    },
  },
  plugins: [],
};

export default config;
