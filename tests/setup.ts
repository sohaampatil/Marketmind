import { beforeEach } from "vitest";
import { clearHealth } from "../src/data-sources/health";

// One test's failed requests must not make the next test wait.
beforeEach(() => clearHealth());
