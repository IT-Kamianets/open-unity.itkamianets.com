import { defineConfig } from '@capawesome/capacitor-electron/config';

// The default policy of @capawesome/capacitor-electron, plus plain http/ws to
// this machine (127.0.0.1 and localhost), where Ollama runs.
const LOCAL = 'http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*';

export default defineConfig({
  window: {
    width: 1200,
    height: 800,
    minWidth: 400,
    minHeight: 600,
  },
  csp: {
    policy: [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "media-src 'self' blob:",
      `connect-src 'self' https: wss: ${LOCAL}`,
      "object-src 'none'",
      "frame-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
});
