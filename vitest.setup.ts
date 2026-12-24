import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(cleanup);

// jsdom does no layout; HeroUI's tabs and toasts measure themselves.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom does no scrolling either.
Element.prototype.scrollIntoView ??= () => {};

// jsdom has no Web Animations; an element with nothing running is what "no animation" looks like.
Element.prototype.getAnimations ??= () => [];
