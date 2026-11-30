import Foundation
import UIKit
import Vision
import FirebaseCore
import FirebaseAILogic

/// The iPhone reading pipeline. Three privacy rules, same as the web app:
///  1. The photo never leaves the phone: Apple Vision reads the text on the device (works on every iPhone).
///  2. If Apple Intelligence is on, Apple's on-device model (via Firebase AI Logic hybrid) pulls out the tasks.
///  3. Otherwise only the TEXT goes to Gemini in the cloud, and only after the caregiver taps "Read it in the cloud".
/// Code then checks every date against the text (DateCheck), so the model can't invent one.
@MainActor
final class Reader: ObservableObject {
    static let cloudModelName = "gemini-3.1-flash-lite"

    private lazy var ai = FirebaseAI.firebaseAI(backend: .googleAI())

    /// True when Apple Intelligence is enabled and the on-device model is ready.
    var onDeviceAvailable: Bool { FirebaseAI.SystemLanguageModel.default.isAvailable }

    /// Step 1: on-device OCR with Apple Vision. No network.
    nonisolated static func recognizeText(in image: UIImage) async throws -> String {
        guard let cg = image.cgImage else { return "" }
        return try await withCheckedThrowingContinuation { cont in
            let req = VNRecognizeTextRequest { req, err in
                if let err { cont.resume(throwing: err); return }
                let lines = (req.results as? [VNRecognizedTextObservation] ?? [])
                    .compactMap { $0.topCandidates(1).first?.string }
                cont.resume(returning: lines.joined(separator: "\n"))
            }
            req.recognitionLevel = .accurate
            req.recognitionLanguages = ["en-US", "es-ES"]
            req.usesLanguageCorrection = true
            do { try VNImageRequestHandler(cgImage: cg, orientation: .up).perform([req]) }
            catch { cont.resume(throwing: error) }
        }
    }

    /// Step 2a: on-device only. Never falls back to the cloud on its own.
    func readOnDevice(_ text: String) async throws -> Reading? {
        let session = ai.generativeModelSession(model: FirebaseAI.SystemLanguageModel.default)
        let response = try await session.respond(to: Prompts.read(text))
        return finish(response.content, text: text, source: .device)
    }

    /// Step 2b: cloud, called only after explicit consent. Sends the recognized text, never the photo.
    func readInCloud(_ text: String) async throws -> Reading? {
        let model = ai.generativeModel(
            modelName: Self.cloudModelName,
            generationConfig: GenerationConfig(temperature: 0.2, responseMIMEType: "application/json")
        )
        let response = try await model.generateContent(Prompts.read(text))
        return finish(response.text ?? "", text: text, source: .cloud)
    }

    private func finish(_ raw: String, text: String, source: Reading.Source) -> Reading? {
        guard var r = Reading.parse(raw) else { return nil }
        r.source = source
        return DateCheck.verify(r, text: text)
    }
}
