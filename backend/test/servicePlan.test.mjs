import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { buildServicePlan } from "../servicePlan.mjs";
import { isTerminalEnabled } from "../shared/src/terminal/terminalAvailability.js";

const names = (plan) => plan.services.map((service) => service.name);

test("local development keeps the terminal enabled by default", () => {
  assert.equal(isTerminalEnabled({}), true);
  const plan = buildServicePlan({ terminalEnabled: isTerminalEnabled({}) });
  assert.deepEqual(names(plan), ["auth", "file", "project", "ai", "terminal"]);
  assert.equal(plan.requiresTerminalImage, true);
  assert.equal(plan.gateway.name, "gateway");
  assert.equal(plan.gateway.readyUrl, "http://127.0.0.1:8000/ready");
});

test("NEXPULSE_TERMINAL_ENABLED=false skips the terminal and its Docker image", () => {
  const env = { NEXPULSE_TERMINAL_ENABLED: "false" };
  assert.equal(isTerminalEnabled(env), false);
  const plan = buildServicePlan({ terminalEnabled: isTerminalEnabled(env) });
  assert.deepEqual(names(plan), ["auth", "file", "project", "ai"]);
  assert.equal(plan.requiresTerminalImage, false);
  assert.equal(plan.gateway.name, "gateway");
});

test("the flag is case-insensitive and trimmed", () => {
  assert.equal(isTerminalEnabled({ NEXPULSE_TERMINAL_ENABLED: " FALSE " }), false);
  assert.equal(isTerminalEnabled({ NEXPULSE_TERMINAL_ENABLED: "False" }), false);
});

test("any other value keeps the terminal enabled", () => {
  for (const value of ["true", "1", "", "yes"]) {
    assert.equal(isTerminalEnabled({ NEXPULSE_TERMINAL_ENABLED: value }), true, value);
  }
});

test("disabling the terminal changes nothing else in the plan", () => {
  const enabled = buildServicePlan({ terminalEnabled: true });
  const disabled = buildServicePlan({ terminalEnabled: false });
  assert.deepEqual(
    disabled.services,
    enabled.services.filter((service) => service.name !== "terminal"),
  );
  assert.deepEqual(disabled.gateway, enabled.gateway);
});

test("each service keeps its documented port and readiness URL", () => {
  const plan = buildServicePlan({ terminalEnabled: true, backendDir: "C:/N/backend" });
  const byName = Object.fromEntries(plan.services.map((service) => [service.name, service]));
  assert.equal(byName.auth.readyUrl, "http://127.0.0.1:8001/ready");
  assert.equal(byName.project.readyUrl, "http://127.0.0.1:8002/ready");
  assert.equal(byName.file.readyUrl, "http://127.0.0.1:8003/ready");
  assert.equal(byName.ai.readyUrl, "http://127.0.0.1:8004/ready");
  assert.equal(byName.terminal.readyUrl, "http://127.0.0.1:8005/ready");
  assert.equal(byName.auth.dir, path.join("C:/N/backend", "services", "auth"));
});
