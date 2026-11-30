/** Prepend Vite's base URL so public-folder paths work on GitHub Pages (/janani/) and locally (/). */
export const base = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;
