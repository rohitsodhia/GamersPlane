import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// jsdom has no layout or scrolling; keep calls observable without its warning.
window.scrollTo = vi.fn();

afterEach(() => {
	cleanup();
});
