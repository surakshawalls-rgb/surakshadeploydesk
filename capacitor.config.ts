import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.surakshasoftware.deploydesk',
  appName: 'Suraksha DeployDesk',
  webDir: 'apps/web/dist/web/browser',
  server: { androidScheme: 'https' }
};

export default config;
