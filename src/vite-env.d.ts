/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_DSE_URL?: string;
  readonly VITE_DUEFLOW_URL?: string;
  readonly VITE_CHAT_CHANNELS?: string;
  readonly VITE_GROUPME_URL?: string;
  readonly VITE_GROUPME_CODE?: string;
  readonly VITE_TEAMREACH_URL?: string;
  readonly VITE_TEAMREACH_CODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
