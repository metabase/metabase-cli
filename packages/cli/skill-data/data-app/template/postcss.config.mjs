// Tailwind runs through PostCSS, not a Vite plugin: the SDK's dev server builds the app bundle
// with `configFile: false`, so a plugin in vite.config.ts never reaches `npm run dev`.
export default { plugins: { "@tailwindcss/postcss": {} } };
