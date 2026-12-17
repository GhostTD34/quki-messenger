/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"Inter"',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      colors: {
        tg: {
          bg: 'rgb(var(--tg-bg) / <alpha-value>)',
          feedBg: 'rgb(var(--tg-feed-bg) / <alpha-value>)',
          sidebar: 'rgb(var(--tg-sidebar) / <alpha-value>)',
          surface: 'rgb(var(--tg-surface) / <alpha-value>)',
          hover: 'var(--tg-hover)',
          border: 'rgb(var(--tg-border) / <alpha-value>)',
          text: 'rgb(var(--tg-text) / <alpha-value>)',
          muted: 'rgb(var(--tg-muted) / <alpha-value>)',
          subtle: 'rgb(var(--tg-subtle) / <alpha-value>)',
          accent: 'rgb(var(--tg-accent) / <alpha-value>)',
          accentHover: 'rgb(var(--tg-accent-hover) / <alpha-value>)',
          activeRow: 'rgb(var(--tg-active-row) / <alpha-value>)',
          bubbleOut: 'rgb(var(--tg-bubble-out) / <alpha-value>)',
          bubbleIn: 'rgb(var(--tg-bubble-in) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};
