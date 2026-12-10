import ExpoModulesCore
import Foundation
import SwiftUI
import Translation
import UIKit

struct MenuTranslationPreparationLabels: Record {
  @Field var title = "Offline translation"
  @Field var message = "Waiting for Apple’s language download…"
  @Field var close = "Close"
}

public final class TavueMenuTranslationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TavueMenuTranslation")

    AsyncFunction("translationStatus") { (source: String, target: String) async -> String in
      guard #available(iOS 26.0, *) else { return "unavailable" }
      return await languagePairStatus(Locale.Language(identifier: source), Locale.Language(identifier: target))
    }

    AsyncFunction("prepareTranslation") { (source: String, target: String, labels: MenuTranslationPreparationLabels?) async -> String in
      guard #available(iOS 26.0, *) else { return "unavailable" }
      return await MenuTranslationPreparation.shared.prepare(
        Locale.Language(identifier: source),
        Locale.Language(identifier: target),
        labels: labels ?? MenuTranslationPreparationLabels()
      )
    }

    AsyncFunction("translateInstalled") { (source: String, target: String, texts: [String]) async -> [String: [String]] in
      guard #available(iOS 26.0, *), !texts.isEmpty, texts.count <= 180,
            texts.allSatisfy({ !$0.isEmpty && $0.utf16.count <= 1024 }) else { return ["engine_failure": []] }
      return await translateInstalled(source: source, target: target, texts: texts)
    }
  }
}

@available(iOS 26.0, *)
private func languagePairStatus(_ source: Locale.Language, _ target: Locale.Language) async -> String {
  let availability: LanguageAvailability
  if #available(iOS 26.4, *) {
    availability = LanguageAvailability(preferredStrategy: .lowLatency)
  } else {
    availability = LanguageAvailability()
  }
  switch await availability.status(from: source, to: target) {
  case .installed: return "installed"
  case .supported: return "supported"
  case .unsupported: return "unsupported"
  @unknown default: return "unavailable"
  }
}

@available(iOS 26.0, *)
private func translateInstalled(source: String, target: String, texts: [String]) async -> [String: [String]] {
  let from = Locale.Language(identifier: source)
  let to = Locale.Language(identifier: target)
  switch await languagePairStatus(from, to) {
  case "supported": return ["missing_languages": []]
  case "unsupported": return ["unsupported": []]
  case "installed": break
  default: return ["engine_failure": []]
  }
  let session: TranslationSession
  if #available(iOS 26.4, *) {
    session = TranslationSession(installedSource: from, target: to, preferredStrategy: .lowLatency)
  } else {
    session = TranslationSession(installedSource: from, target: to)
  }
  let requests = texts.enumerated().map { index, text in
    TranslationSession.Request(sourceText: text, clientIdentifier: String(index))
  }
  do {
    let replies = try await session.translations(from: requests)
    guard replies.count == requests.count else { return ["engine_failure": []] }
    var output = Array(repeating: "", count: texts.count)
    for reply in replies {
      guard let identity = reply.clientIdentifier, let index = Int(identity),
            output.indices.contains(index), output[index].isEmpty,
            !reply.targetText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return ["engine_failure": []] }
      output[index] = reply.targetText
    }
    return ["translated": output]
  } catch {
    return ["engine_failure": []]
  }
}

@available(iOS 26.0, *)
@MainActor
private final class MenuTranslationPreparation {
  static let shared = MenuTranslationPreparation()
  private var busy = false

  func prepare(_ source: Locale.Language, _ target: Locale.Language, labels: MenuTranslationPreparationLabels) async -> String {
    guard !busy else { return "unavailable" }
    busy = true
    defer { busy = false }
    let initial = await languagePairStatus(source, target)
    guard initial == "supported" else { return initial }
    guard let presenter = foregroundPresenter() else { return "unavailable" }

    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      let completion = PreparationCompletion(continuation)
      let view = LanguageDownloadView(source: source, target: target, labels: labels) {
        completion.dismiss()
      }
      let host = UIHostingController(rootView: view)
      completion.host = host
      host.modalPresentationStyle = .formSheet
      host.isModalInPresentation = true
      presenter.present(host, animated: true)
      DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
        if host.presentingViewController == nil { completion.dismiss() }
      }
    }
    // Apple may let the person use a downloaded model, decline or close the
    // prompt, or finish downloading later. Never infer readiness from dismissal.
    return await languagePairStatus(source, target)
  }

  private func foregroundPresenter() -> UIViewController? {
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .filter { $0.activationState == .foregroundActive }
      .flatMap { $0.windows }
      .first(where: { $0.isKeyWindow })
    guard var top = window?.rootViewController else { return nil }
    while let presented = top.presentedViewController { top = presented }
    return top.viewIfLoaded?.window != nil && !top.isBeingDismissed && !top.isBeingPresented ? top : nil
  }
}

@available(iOS 26.0, *)
@MainActor
private final class PreparationCompletion {
  weak var host: UIViewController?
  private var continuation: CheckedContinuation<Void, Never>?

  init(_ continuation: CheckedContinuation<Void, Never>) { self.continuation = continuation }

  func dismiss() {
    guard let continuation else { return }
    self.continuation = nil
    if let host, host.presentingViewController != nil {
      host.dismiss(animated: true) { continuation.resume() }
    } else {
      continuation.resume()
    }
  }
}

@available(iOS 26.0, *)
private struct LanguageDownloadView: View {
  let source: Locale.Language
  let target: Locale.Language
  let labels: MenuTranslationPreparationLabels
  let finish: @MainActor () -> Void

  var body: some View {
    VStack(spacing: 16) {
      ProgressView()
      Text(verbatim: labels.title).font(.headline)
      Text(verbatim: labels.message).foregroundStyle(.secondary).multilineTextAlignment(.center)
      Button(action: { finish() }) { Text(verbatim: labels.close) }
    }
    .padding(28)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .translationTask(configuration) { session in
      // Apple presents and manages its own consent and download UI.
      try? await session.prepareTranslation()
      finish()
    }
  }

  private var configuration: TranslationSession.Configuration {
    if #available(iOS 26.4, *) {
      return TranslationSession.Configuration(source: source, target: target, preferredStrategy: .lowLatency)
    }
    return TranslationSession.Configuration(source: source, target: target)
  }
}
