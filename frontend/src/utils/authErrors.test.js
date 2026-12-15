import assert from "node:assert/strict";
import test from "node:test";
import { authErrorMessage } from "./authErrors.js";

test("authErrorMessage maps popup-blocked to an actionable message", () => {
  assert.equal(
    authErrorMessage({ code: "auth/popup-blocked" }),
    "Your browser blocked the sign-in popup. Allow popups for this site and try again.",
  );
});

test("authErrorMessage maps popup cancellation to the fallback without retrying", () => {
  assert.equal(
    authErrorMessage({ code: "auth/popup-closed-by-user" }, "Sign in failed."),
    "Sign in failed.",
  );
});

test("authErrorMessage maps network failures to a recovery message", () => {
  assert.equal(
    authErrorMessage({ code: "auth/network-request-failed" }),
    "Network error. Check your connection and try again.",
  );
});

test("authErrorMessage maps provider and configuration errors", () => {
  assert.equal(
    authErrorMessage({ code: "auth/unauthorized-domain" }),
    "This domain is not authorized for Google sign-in. Add it in the Firebase console under Authentication -> Settings -> Authorized domains.",
  );
  assert.equal(
    authErrorMessage({ code: "auth/invalid-api-key" }),
    "Sign-in is not configured correctly. Check the Firebase API key and try again.",
  );
  assert.equal(
    authErrorMessage({ code: "auth/operation-not-allowed" }),
    "This sign-in method is not enabled. Enable it in the Firebase console and try again.",
  );
});

test("authErrorMessage returns the fallback for unmapped errors", () => {
  assert.equal(
    authErrorMessage({ code: "auth/something-else" }, "Sign in failed."),
    "Sign in failed.",
  );
});

test("authErrorMessage surfaces backend session errors instead of a generic failure", () => {
  assert.equal(
    authErrorMessage({
      response: { status: 401, data: { message: "Invalid or expired token" } },
    }),
    "Your session is no longer valid. Please sign in again.",
  );

  assert.equal(
    authErrorMessage({
      response: { status: 503, data: { message: "Could not create session. Try again." } },
    }),
    "Could not create session. Try again.",
  );
});
