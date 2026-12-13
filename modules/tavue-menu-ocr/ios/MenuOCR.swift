import Foundation
import ImageIO
import Vision

enum MenuOCR {
  private static let maxImages = 8
  private static let maxImageEdge = 2400
  private static let maxImageBytes = 32 * 1024 * 1024
  private static let maxLines = 420

  // All-or-nothing across pages: preserve page indexes and let the outer
  // scanner use the original route if OCR can't read any one page.
  static func recognize(_ uris: [String]) -> [[[String: Any]]]? {
    guard !uris.isEmpty, uris.count <= maxImages else { return nil }
    var pages: [[[String: Any]]] = []
    for uri in uris {
      guard let lines = autoreleasepool(invoking: { recognizePage(uri) }) else { return nil }
      pages.append(lines)
    }
    return pages
  }

  static func recognizePage(_ uri: String, accurate: Bool = false) -> [[String: Any]]? {
    guard let url = URL(string: uri), url.isFileURL,
          url.host == nil || url.host == "" || url.host == "localhost",
          url.query == nil, url.fragment == nil,
          let properties = try? url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey]),
          properties.isRegularFile == true, let size = properties.fileSize,
          size > 0, size <= maxImageBytes,
          let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxImageEdge,
          ] as CFDictionary) else { return nil }

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = accurate ? .accurate : .fast
    if accurate {
      if #available(iOS 16.0, *) { request.automaticallyDetectsLanguage = true }
    } else {
      request.recognitionLanguages = ["en-GB", "en-US"]
    }
    request.usesLanguageCorrection = true
    do {
      // ImageIO already applied its EXIF transform while downsizing.
      try VNImageRequestHandler(cgImage: image, orientation: .up).perform([request])
    } catch {
      return nil
    }

    let lines = (request.results ?? []).compactMap { observation -> Line? in
      guard let candidate = observation.topCandidates(1).first else { return nil }
      let text = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
      let box = observation.boundingBox
      guard !text.isEmpty, box.minX.isFinite, box.minY.isFinite, box.width.isFinite, box.height.isFinite,
            candidate.confidence.isFinite else { return nil }
      // Vision uses bottom-left; scanner UI and transport use top-left.
      let left = clamp(box.minX), right = clamp(box.maxX)
      let top = clamp(1 - box.maxY), bottom = clamp(1 - box.minY)
      guard right > left, bottom > top else { return nil }
      return Line(text: text, x: left, y: top, width: right - left, height: bottom - top, confidence: candidate.confidence)
    }
    guard !lines.isEmpty, lines.count <= maxLines else { return nil }
    return lines.sorted {
      if $0.y != $1.y { return $0.y < $1.y }
      if $0.x != $1.x { return $0.x < $1.x }
      return $0.text < $1.text
    }.map { line in
      [
        "text": line.text, "x": line.x, "y": line.y,
        "width": line.width, "height": line.height, "confidence": Double(line.confidence),
      ]
    }
  }

  private static func clamp(_ value: CGFloat) -> Double { min(1, max(0, Double(value))) }

  private struct Line {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let confidence: Float
  }
}
