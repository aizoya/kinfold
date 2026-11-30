# Kinfold for iPhone (in development)

Status: **source written, not yet built or tested on a device.** Coming to the App Store; not available yet.

## What it does
1. You pick a photo of a health letter, bill or prescription.
2. **Apple Vision reads the text on the iPhone.** The photo never leaves the phone. This works on every iPhone.
3. **On iPhones with Apple Intelligence** (iPhone 15 Pro and newer), Apple's on-device model pulls out the tasks, dates and questions through Firebase AI Logic hybrid inference. Nothing goes to the cloud.
4. **On other iPhones**, Kinfold asks first. Only after you tap "Read in the cloud" does the recognized *text* (never the photo) go to Gemini (`gemini-3.1-flash-lite`).
5. Code, not AI, checks every date against the text. Any date the model made up is removed and flagged, using the same rule as the web app (`DateCheck.swift`, ported from `src/logic.js`).

English and Spanish, AIZOYA navy and gold.

## Why it's built this way
Firebase AI Logic's iOS hybrid inference uses Apple's Foundation Models framework. It needs:
- Firebase SDK 12.13.0 or later, installed with Swift Package Manager;
- a device with Apple Intelligence on.

It takes text only on the device, which is why Apple Vision does the reading first. Expo/React Native can't use it yet, so this app is native SwiftUI.

## Build (on a Mac with Xcode)
1. In the Firebase console (project used by kinfold.aizoya.com), add an iOS app with bundle ID `com.aizoya.kinfold`. Download `GoogleService-Info.plist` into `ios/Kinfold/`. It is not committed.
2. Under App Check, register the iOS app with **App Attest**.
3. Run `brew install xcodegen && cd ios && xcodegen`, then open `Kinfold.xcodeproj`.
4. Set the signing team to AIZOYA, then run the unit tests (`DateCheckTests`) and the app.

## Still to do
- First build and fix any compile errors (the source was written without Xcode).
- Test the cloud path on an iPhone without Apple Intelligence, and the on-device path on an iPhone 15 Pro or newer.
- Family tasks and sharing (Firestore), like the web app.
- TestFlight, then App Store review.
