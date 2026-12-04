import type { CapacitorConfig } from '@capacitor/cli';

// Set by `npm run electron:dev` so Electron loads the live `ng serve` app.
// Android, iOS and packaged Electron builds never see it and use webDir.
const devServerUrl = process.env['CAP_DEV_SERVER_URL'];

const config: CapacitorConfig = {
  appId: 'open.unity.itkp',
  appName: 'Open Unity',
  webDir: 'dist/app/browser',
  ...(devServerUrl ? { server: { url: devServerUrl, cleartext: true } } : {}),
};

export default config;
