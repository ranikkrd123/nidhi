import {defineConfig} from 'vitest/config';
// Each test file builds its own temporary database (39 migrations) and hashes seed passwords before
// its first test. When every file starts at once that setup can exceed the 10 second default.
export default defineConfig({test: {hookTimeout: 60000}});
