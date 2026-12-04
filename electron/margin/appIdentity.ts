import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

declare const __MARGIN_APP_IDENTITY__: { variant: string; name: string; appId: string };
export const APP_IDENTITY = __MARGIN_APP_IDENTITY__;

// Every identity, the formal release one included, runs wherever it is installed. Only
// building the release identity is restricted to GitHub Actions (selectIdentity, PLAN R10).
export function initializeAppIdentity(): void {
  app.setName(APP_IDENTITY.name);
  const userData = path.join(app.getPath('appData'), APP_IDENTITY.name);
  fs.mkdirSync(userData, { recursive: true });
  app.setPath('userData', userData);
  app.setPath('sessionData', userData);
  app.setAppLogsPath(userData);
  app.setAppUserModelId(APP_IDENTITY.appId);
}
