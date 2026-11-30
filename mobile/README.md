# Kinfold for iPhone (Expo, in development)

**Status (Nov 30, 2026):** the JavaScript typechecks and bundles for iOS, and Expo autolinks the native module. It has **not yet been built or run on an iPhone.** It is not in the App Store yet.

## How it reads a letter
1. **Photo:** you take or choose a photo. **Apple Vision reads the text on the iPhone** (`modules/kinfold-ai/ios/KinfoldAiModule.swift`). The photo never leaves the phone.
2. **Private reading:** on iPhones with Apple Intelligence on (iPhone 15 Pro, iPhone 16 or newer, iOS 26+), **Apple's on-device model** (Foundation Models) turns the text into a summary, tasks and questions. Nothing goes to the cloud.
3. **Cloud, only with consent:** on other iPhones, Kinfold asks first. Only after "Yes, read it in the cloud" does the **text** (never the photo) go to Gemini (`gemini-3.1-flash-lite`) through **Firebase AI Logic** (`@react-native-firebase/ai`). **App Check with App Attest** protects the call.
4. **Code checks the AI:** the app uses the same rules file as the web app (`src/logic.js`, copied from `../src/logic.js`, which has 16 unit tests). Every date must appear in the text, or it is removed and flagged. Because the phone reads the photo into text first, photo dates get checked too.

English and Spanish (`src/strings.ts`), in AIZOYA navy and gold.

### Why not Firebase's Swift hybrid model?
Firebase AI Logic's iOS hybrid inference (Apple Foundation Models with Gemini fallback) is only offered through Swift Package Manager. Expo's SwiftPM linking is still a preview. So the on-device step calls Apple's Foundation Models directly, and the cloud step uses Firebase AI Logic. The result is the same privacy rule: never fall back to the cloud without asking.

## Setup (owner steps, once)
1. **Firebase console** (project `kinfold-a9b71`): add an iOS app with bundle ID `com.aizoya.kinfold`. Download `GoogleService-Info.plist` into `mobile/` (it is gitignored). Upload it to EAS as a file environment variable for cloud builds.
2. **App Check:** register the iOS app with **App Attest**. For development builds, register the debug token the app prints.
3. **EAS:** `cd mobile && npx eas-cli login`, then `npx eas-cli build -p ios --profile development`. EAS asks for the Apple Developer sign-in and handles signing in the cloud, so no local Xcode is needed.

## Run
```bash
cd mobile
npm install
npm run typecheck
npx expo start --dev-client   # needs the development build; Expo Go lacks the native module
```

## Still to do
- First EAS development build, then fix anything that only shows up on a device.
- Test on an iPhone without Apple Intelligence (cloud path, e.g. iPhone 13 Pro Max) and on one with it (on-device path).
- Family plan and sharing (Firestore), the same as the web app.
- TestFlight, then App Store review.
