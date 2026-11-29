// The internal services sit behind the gateway and identify the user from an
// `x-user-id` header. That is only safe if the caller really is the gateway, so
// they share a secret that a browser never sees.
//
// Fail closed in production: a missing secret is a deployment bug, not a mode.
// The local-development exception allows the documented open mode only when
// NODE_ENV is not "production".

const PRODUCTION_MIN_SECRET_LENGTH = 64;

export const getInternalSecret = () => (process.env.INTERNAL_SECRET || "").trim();

export const internalAuth = (req, res, next) => {
  const secret = getInternalSecret();

  if (process.env.NODE_ENV === "production") {
    // Fail closed even if the boot-time assertion was bypassed.
    if (!secret || req.get("x-internal-secret") !== secret) {
      return res.status(401).json({ message: "unauthorized" });
    }
    return next();
  }

  // Local development exception: no secret configured means the developer
  // opted into the documented open mode. Production never reaches this branch.
  if (!secret) return next();

  if (req.get("x-internal-secret") === secret) return next();

  return res.status(401).json({ message: "unauthorized" });
};

export const internalHeaders = () => {
  const secret = getInternalSecret();
  return secret ? { "x-internal-secret": secret } : {};
};

/** Refuse to boot in production without a usable shared secret. */
export const assertInternalSecret = (label) => {
  const secret = getInternalSecret();
  if (secret) {
    if (process.env.NODE_ENV === "production" && secret.length < PRODUCTION_MIN_SECRET_LENGTH) {
      console.error(
        `[${label}] INTERNAL_SECRET is too weak in production (minimum ${PRODUCTION_MIN_SECRET_LENGTH} characters): ` +
          "refusing to start. Set a long random shared secret before deploying.",
      );
      process.exit(1);
    }
    return true;
  }

  if (process.env.NODE_ENV === "production") {
    console.error(
      `[${label}] INTERNAL_SECRET is required in production: the service trusts the ` +
        "x-user-id header and must only accept calls from the gateway.",
    );
    process.exit(1);
  }

  console.warn(
    `[${label}] INTERNAL_SECRET is not set - running in open dev mode. ` +
      "Set it before exposing this service to anything but localhost.",
  );
  return false;
};

/**
 * Internal services bind to loopback by default; only the gateway should be
 * reachable. Set HOST=0.0.0.0 when running each service in its own container.
 */
export const listenHost = () => (process.env.HOST || "127.0.0.1").trim();
