// Vite's `?raw`: the text of a file, embedded in the bundle.
declare module '*.html?raw' {
  const text: string;
  export default text;
}
