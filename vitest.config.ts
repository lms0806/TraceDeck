import { defineConfig, configDefaults } from "vitest/config";

export default defineConfig({
  test: {
    include: [...configDefaults.include, "src/**/*_test.ts"],
  },
});
