import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { TELEMETRY_SINK } from './app/contracts/tokens';

async function enableMockApi(): Promise<void> {
  const { startMockWorker } = await import('./app/mocks/browser');
  await startMockWorker();
}

enableMockApi()
  .then(() => bootstrapApplication(App, appConfig))
  .then(async (appRef) => {
    const { setMockServerTelemetrySink } = await import('./app/mocks/mock-server-telemetry');
    setMockServerTelemetrySink(appRef.injector.get(TELEMETRY_SINK));
  })
  .catch((err) => console.error(err));
