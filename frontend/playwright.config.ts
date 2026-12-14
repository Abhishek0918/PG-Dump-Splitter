import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  outputDir: "../.phase1/browser",
  workers: 1,
  timeout: 90000,
  expect: {timeout: 12000},
  use: {baseURL: process.env.CI ? "http://127.0.0.1:8091" : "http://127.0.0.1:8092",
    screenshot:"only-on-failure", viewport:{width:1440,height:900}},
});
