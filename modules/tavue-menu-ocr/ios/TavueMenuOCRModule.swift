import ExpoModulesCore
import Foundation

public final class TavueMenuOCRModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TavueMenuOCR")

    AsyncFunction("recognizeMenuText") { (uris: [String]) async -> [[[String: Any]]]? in
      await withCheckedContinuation { continuation in
        menuOCRQueue.async {
          continuation.resume(returning: MenuOCR.recognize(uris))
        }
      }
    }
  }
}

private let menuOCRQueue = DispatchQueue(label: "com.tavue.menu-ocr", qos: .userInitiated)
