/// <reference types="vite/client" />

declare module "*.svg?raw" {
  const src: string;
  export default src;
}

interface ImportMetaEnv {
  /** "1" under `npm run demo` (P4): shows the «Демо-данные» badge. */
  readonly VITE_LEVEX_DEMO?: string;
}
