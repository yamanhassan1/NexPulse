# Android Production Release Checklist

The release build is **debug-signed** until the values below are provided. It is suitable for
device testing only, never for the Play Store.

## Signing (user-provided, never commit)

`mobile/android/app/build.gradle` reads the keystore from environment variables or Gradle
properties. Create a keystore once and keep it outside the repository:

```powershell
keytool -genkeypair -v -keystore <path>\nexpulse-release.keystore `
  -alias nexpulse -keyalg RSA -keysize 2048 -validity 10000
```

Provide all four values (environment variables shown):

```
NEXPULSE_RELEASE_STORE_FILE=<absolute path to the keystore>
NEXPULSE_RELEASE_STORE_PASSWORD=<store password>
NEXPULSE_RELEASE_KEY_ALIAS=nexpulse
NEXPULSE_RELEASE_KEY_PASSWORD=<key password>
```

The build fails loudly if only some values are set, and never falls back to production
signing silently.

## Gateway URL

Release builds refuse cleartext URLs. Build with an HTTPS gateway:

```
EXPO_PUBLIC_API_URL=https://<gateway-host>
```

`mobile/.env` holds development values and must not be shipped into a production build.

## Google / Firebase

- Register the production signing certificate's SHA-1 and SHA-256 on the Android OAuth
  client (Google Cloud Console), and add the SHA-1 to the Firebase Android app.
- Keep the Web OAuth client as the Credential Manager server client ID.

## Versioning

Update `versionCode` (integer, must increase) and `versionName` in
`mobile/android/app/build.gradle` before every store upload.

## Build and verify

```powershell
cd C:\N\mobile\android
.\gradlew.bat :app:bundleRelease   # AAB for Play Store
.\gradlew.bat :app:assembleRelease # APK for direct distribution
```

Verify the signer is the production certificate (not `CN=Android Debug`):

```powershell
apksigner verify --print-certs app-release.apk
```

Then install the signed artifact on a physical device and re-test authentication, API
connectivity, AI, file operations and terminal before distribution.

## Current blockers

- No production keystore or signing secrets are configured.
- No HTTPS gateway is configured.
- Production OAuth fingerprints are not registered.
