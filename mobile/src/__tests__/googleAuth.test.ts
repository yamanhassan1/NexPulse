/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  attemptCredentialStateClear,
  completeGoogleSignIn,
  GoogleSignInError,
  googleSignInErrorMessage,
  selectGoogleSignInStrategy,
} from "../services/googleAuthCore.ts";
import { mapFirebaseError } from "../utils/firebaseErrors.ts";

const isGoogleError =
  (code: string) =>
  (error: unknown): boolean =>
    error instanceof GoogleSignInError && error.code === code;

test("google sign-in returns the gateway session on success", async () => {
  const calls: string[] = [];
  const user = { _id: "user-1", name: "Ada" };

  const result = await completeGoogleSignIn({
    getCredential: async () => ({ type: "success", idToken: "google-id-token" }),
    exchangeWithFirebase: async (token) => {
      calls.push(`firebase:${token}`);
      return "firebase-id-token";
    },
    establishSession: async (token) => {
      calls.push(`gateway:${token}`);
      return user;
    },
  });

  assert.deepEqual(result, user);
  assert.deepEqual(calls, [
    "firebase:google-id-token",
    "gateway:firebase-id-token",
  ]);
});

test("google sign-in propagates the persisted session", async () => {
  const persisted: string[] = [];
  const user = { _id: "user-2" };
  const result = await completeGoogleSignIn({
    getCredential: async () => ({ type: "success", idToken: "g-token" }),
    exchangeWithFirebase: async () => "f-token",
    establishSession: async (token) => {
      persisted.push(token);
      return user;
    },
  });
  assert.deepEqual(persisted, ["f-token"]);
  assert.equal(result, user);
});

test("google sign-in reports cancellation without exchanging tokens", async () => {
  let exchanged = false;
  await assert.rejects(
    () =>
      completeGoogleSignIn({
        getCredential: async () => ({ type: "cancelled" }),
        exchangeWithFirebase: async () => {
          exchanged = true;
          return "f";
        },
        establishSession: async () => ({}),
      }),
    isGoogleError("cancelled"),
  );
  assert.equal(exchanged, false);
});

test("google sign-in maps credential retrieval failures", async () => {
  await assert.rejects(
    () =>
      completeGoogleSignIn({
        getCredential: async () => {
          throw new Error("Play Services unavailable");
        },
        exchangeWithFirebase: async () => "f",
        establishSession: async () => ({}),
      }),
    (error: unknown) =>
      isGoogleError("unavailable")(error) &&
      (error as Error).message.includes("Play Services"),
  );
});

test("google sign-in rejects a missing or blank ID token", async () => {
  let exchanged = false;
  await assert.rejects(
    () =>
      completeGoogleSignIn({
        getCredential: async () => ({ type: "success", idToken: "   " }),
        exchangeWithFirebase: async () => {
          exchanged = true;
          return "f";
        },
        establishSession: async () => ({}),
      }),
    isGoogleError("no-id-token"),
  );
  assert.equal(exchanged, false);
});

test("google sign-in surfaces Firebase Identity Toolkit failures", async () => {
  let sessionStarted = false;
  await assert.rejects(
    () =>
      completeGoogleSignIn({
        getCredential: async () => ({ type: "success", idToken: "g-token" }),
        exchangeWithFirebase: async () => {
          throw new Error("INVALID_IDP_RESPONSE");
        },
        establishSession: async () => {
          sessionStarted = true;
          return {};
        },
      }),
    isGoogleError("firebase"),
  );
  assert.equal(sessionStarted, false);
});

test("google sign-in surfaces gateway session failures", async () => {
  await assert.rejects(
    () =>
      completeGoogleSignIn({
        getCredential: async () => ({ type: "success", idToken: "g-token" }),
        exchangeWithFirebase: async () => "f-token",
        establishSession: async () => {
          throw new Error("Request failed (502)");
        },
      }),
    (error: unknown) =>
      isGoogleError("gateway")(error) &&
      (error as Error).message.includes("502"),
  );
});

test("credential state clearing is best effort during sign-out", async () => {
  assert.equal(await attemptCredentialStateClear(async () => {}), true);
  assert.equal(
    await attemptCredentialStateClear(async () => {
      throw new Error("native failure");
    }),
    false,
  );
});

test("error copy never leaks tokens", () => {
  const error = new GoogleSignInError("firebase", "Firebase rejected the account.");
  assert.equal(googleSignInErrorMessage(error), "Firebase rejected the account.");
  assert.equal(googleSignInErrorMessage(new Error("boom")), "boom");
  assert.ok(!googleSignInErrorMessage(error).includes("google-id-token"));
});

test("Android selects Credential Manager; iOS and web keep auth-session", () => {
  assert.equal(selectGoogleSignInStrategy("android"), "credential-manager");
  assert.equal(selectGoogleSignInStrategy("ios"), "auth-session");
  assert.equal(selectGoogleSignInStrategy("web"), "auth-session");
  assert.equal(selectGoogleSignInStrategy("windows"), "auth-session");
});

test("email/password Firebase error mapping is preserved", () => {
  assert.equal(mapFirebaseError("INVALID_LOGIN_CREDENTIALS"), "Incorrect email or password.");
  assert.equal(mapFirebaseError("INVALID_PASSWORD"), "Incorrect email or password.");
  assert.equal(mapFirebaseError("EMAIL_NOT_FOUND"), "Incorrect email or password.");
  assert.equal(mapFirebaseError("EMAIL_EXISTS"), "An account with this email already exists.");
  assert.equal(mapFirebaseError("WEAK_PASSWORD"), "Password must be at least 8 characters.");
  assert.equal(mapFirebaseError("TOO_MANY_ATTEMPTS_TRY_LATER"), "Too many attempts. Please try again later.");
  assert.equal(mapFirebaseError("USER_DISABLED"), "This account has been disabled.");
  assert.match(mapFirebaseError("EMAIL_NOT_VERIFIED"), /Verify your email address/);
  assert.equal(mapFirebaseError("SOMETHING_NEW"), "Authentication failed (SOMETHING_NEW).");
  assert.equal(mapFirebaseError(""), "Authentication failed.");
});
