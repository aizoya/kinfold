import ExpoModulesCore
import UIKit
import Vision
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Kinfold's on-device half, called from JavaScript (modules/kinfold-ai/index.ts).
///  - recognizeText: Apple Vision reads the photo on the iPhone. Works on every supported iPhone. No network.
///  - onDeviceStatus / readOnDevice: Apple's on-device model (Foundation Models, iOS 26+ with Apple Intelligence on).
/// Anything that would go to the cloud is decided in JavaScript, and only after the caregiver says yes.
public class KinfoldAiModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KinfoldAi")

    AsyncFunction("recognizeText") { (uri: String) async throws -> String in
      guard let url = URL(string: uri), let image = UIImage(contentsOfFile: url.path), let cg = image.cgImage else {
        throw Exception(name: "BadImage", description: "Could not open the photo.")
      }
      return try await withCheckedThrowingContinuation { cont in
        let request = VNRecognizeTextRequest { req, err in
          if let err { cont.resume(throwing: err); return }
          let lines = (req.results as? [VNRecognizedTextObservation] ?? []).compactMap { $0.topCandidates(1).first?.string }
          cont.resume(returning: lines.joined(separator: "\n"))
        }
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["en-US", "es-ES"]
        request.usesLanguageCorrection = true
        do {
          try VNImageRequestHandler(cgImage: cg, orientation: Self.orientation(image.imageOrientation)).perform([request])
        } catch {
          cont.resume(throwing: error)
        }
      }
    }

    /// "available" | "notEnabled" | "notReady" | "unsupported"
    Function("onDeviceStatus") { () -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        switch SystemLanguageModel.default.availability {
        case .available: return "available"
        case .unavailable(.appleIntelligenceNotEnabled): return "notEnabled"
        case .unavailable(.modelNotReady): return "notReady"
        default: return "unsupported"
        }
      }
      #endif
      return "unsupported"
    }

    AsyncFunction("readOnDevice") { (instructions: String, prompt: String) async throws -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        let session = LanguageModelSession(instructions: instructions)
        let response = try await session.respond(to: prompt)
        return response.content
      }
      #endif
      throw Exception(name: "Unavailable", description: "No on-device model on this iPhone.")
    }
  }

  private static func orientation(_ o: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch o {
    case .up: return .up
    case .down: return .down
    case .left: return .left
    case .right: return .right
    case .upMirrored: return .upMirrored
    case .downMirrored: return .downMirrored
    case .leftMirrored: return .leftMirrored
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }
}
