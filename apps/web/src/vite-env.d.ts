/// <reference types="vite/client" />

// FS-04: typed build variables. Only VITE_ names reach the browser bundle, so none may hold a secret.
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
