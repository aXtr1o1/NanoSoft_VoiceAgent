import '@testing-library/jest-dom'

// JSDOM doesn't include `fetch` by default. The app triggers `fetch()` in effects,
// so provide a small mock to keep unit tests deterministic and offline.
if (typeof globalThis.fetch !== "function") {
  globalThis.fetch = jest.fn(async () => ({
    ok: false,
    status: 0,
    json: async () => ({}),
    text: async () => "",
  }));
}
