import { setupServer } from 'msw/node';
import { createHandlers, MockHandlerOptions } from './handlers';
import { InMemoryStorageAdapter, MockStore } from './mock-store';

export function createTestMockEnvironment(
  referenceNow: Date = new Date('2026-12-20T12:00:00.000Z'),
  options: MockHandlerOptions = {},
) {
  const store = new MockStore(new InMemoryStorageAdapter(), referenceNow);
  const server = setupServer(
    ...createHandlers(store, {
      simulatedDelayMs: 0,
      getNow: () => referenceNow,
      ...options,
    }),
  );

  return { store, server };
}
