/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  devApiUrlForPlatform,
  isCleartextUrl,
  normalizeApiUrl,
  resolveApiUrl,
} from "../utils/apiUrl.ts";

test("development builds default to the emulator loopback", () => {
  assert.equal(
    resolveApiUrl({ platform: "android", isDev: true }).url,
    "http://10.0.2.2:8000",
  );
  assert.equal(
    resolveApiUrl({ platform: "ios", isDev: true }).url,
    "http://localhost:8000",
  );
  assert.equal(devApiUrlForPlatform("android"), "http://10.0.2.2:8000");
});

test("development builds prefer a stored override (USB or LAN)", () => {
  const usb = resolveApiUrl({
    configured: "http://10.0.2.2:8000",
    stored: "http://127.0.0.1:8000",
    platform: "android",
    isDev: true,
  });
  assert.equal(usb.url, "http://127.0.0.1:8000");
  assert.equal(usb.source, "stored");

  const lan = resolveApiUrl({
    stored: "http://192.168.1.105:8000/",
    platform: "android",
    isDev: true,
  });
  assert.equal(lan.url, "http://192.168.1.105:8000");
});

test("configured URL wins over the development default but not the stored override", () => {
  assert.equal(
    resolveApiUrl({
      configured: "http://192.168.1.105:8000",
      platform: "android",
      isDev: true,
    }).source,
    "configured",
  );
  assert.equal(
    resolveApiUrl({
      configured: "http://192.168.1.105:8000",
      stored: "http://127.0.0.1:8000",
      platform: "android",
      isDev: true,
    }).url,
    "http://127.0.0.1:8000",
  );
});

test("production builds accept only https URLs", () => {
  const https = resolveApiUrl({
    configured: "https://api.nexpulse.example/",
    platform: "android",
    isDev: false,
  });
  assert.equal(https.url, "https://api.nexpulse.example");
  assert.equal(https.source, "configured");
  assert.deepEqual(https.rejectedCleartext, []);

  const http = resolveApiUrl({
    configured: "http://10.0.2.2:8000",
    platform: "android",
    isDev: false,
  });
  assert.equal(http.url, null);
  assert.equal(http.source, "none");
  assert.deepEqual(http.rejectedCleartext, ["http://10.0.2.2:8000"]);
});

test("production builds ignore cleartext overrides but keep an https fallback", () => {
  const result = resolveApiUrl({
    configured: "https://staging.nexpulse.example",
    stored: "http://127.0.0.1:8000",
    platform: "android",
    isDev: false,
  });
  assert.equal(result.url, "https://staging.nexpulse.example");
  assert.deepEqual(result.rejectedCleartext, ["http://127.0.0.1:8000"]);
});

test("production builds never fall back to a development URL", () => {
  const result = resolveApiUrl({ platform: "android", isDev: false });
  assert.equal(result.url, null);
  assert.equal(result.source, "none");
});

test("normalizeApiUrl trims and validates", () => {
  assert.equal(normalizeApiUrl("  http://127.0.0.1:8000/// "), "http://127.0.0.1:8000");
  assert.equal(normalizeApiUrl("https://api.nexpulse.example/"), "https://api.nexpulse.example");
  assert.equal(normalizeApiUrl("ftp://bad"), null);
  assert.equal(normalizeApiUrl("not-a-url"), null);
  assert.equal(normalizeApiUrl(""), null);
  assert.equal(normalizeApiUrl(undefined), null);
  assert.equal(isCleartextUrl("http://127.0.0.1:8000"), true);
  assert.equal(isCleartextUrl("https://api.nexpulse.example"), false);
});
