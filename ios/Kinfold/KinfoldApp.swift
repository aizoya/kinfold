import SwiftUI
import FirebaseCore
import FirebaseAppCheck

/// App Check with App Attest protects the Gemini API, same role reCAPTCHA Enterprise plays on the web.
final class KinfoldAppCheckFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? {
        #if targetEnvironment(simulator)
        return AppCheckDebugProvider(app: app)
        #else
        return AppAttestProvider(app: app)
        #endif
    }
}

@main
struct KinfoldApp: App {
    init() {
        AppCheck.setAppCheckProviderFactory(KinfoldAppCheckFactory())
        FirebaseApp.configure() // reads GoogleService-Info.plist (not committed; see ios/README.md)
    }

    var body: some Scene {
        WindowGroup { ContentView() }
    }
}

enum Brand {
    static let navy = Color(red: 7 / 255, green: 28 / 255, blue: 69 / 255)   // #071C45
    static let gold = Color(red: 215 / 255, green: 176 / 255, blue: 106 / 255) // #D7B06A
}
