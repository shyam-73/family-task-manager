/** Colours are CSS variables (space-separated RGB) so Parent / Member identities and dark / light themes swap at runtime. */
const c = (n) => `rgb(var(--${n}) / <alpha-value>)`;
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: { bg: c('bg'), surface: c('surface'), ink: c('ink'), mute: c('mute'), line: c('line'),
        accent: c('accent'), accent2: c('accent2'), ok: c('ok'), warn: c('warn'), bad: c('bad') },
      fontFamily: { sans: ['"Manrope Variable"', 'system-ui', 'sans-serif'], display: ['"Sora Variable"', '"Manrope Variable"', 'system-ui', 'sans-serif'] },
      boxShadow: { glass: '0 10px 40px -12px rgb(var(--shadow) / .45)', lift: '0 24px 60px -20px rgb(var(--shadow) / .6)' },
      borderRadius: { xl2: '1.25rem' },
    },
  },
  plugins: [],
};
