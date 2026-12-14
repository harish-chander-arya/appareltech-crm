import type { Config } from 'tailwindcss';
export default { content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'], theme: { extend: { colors: { brand: '#C1232B', ink: '#18181B', canvas: '#F7F7F8' }, boxShadow: { soft: '0 8px 30px rgba(24,24,27,.06)' } } }, plugins: [] } satisfies Config;
