import { setupWorker } from 'msw/browser';
import { createHandlers } from './handlers';
import { createMockStore } from './mock-store';

export const browserMockStore = createMockStore();

export const worker = setupWorker(
  ...createHandlers(browserMockStore, {
    simulatedDelayMs: 120,
  }),
);

export async function startMockWorker(): Promise<void> {
  await worker.start({
    onUnhandledRequest: 'bypass',
    serviceWorker: {
      url: '/mockServiceWorker.js',
    },
  });
}
