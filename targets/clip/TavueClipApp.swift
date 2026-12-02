import AVFoundation
import SwiftUI
import UIKit

@main
struct TavueClipApp: App {
    var body: some Scene {
        WindowGroup {
            MenuView()
                .preferredColorScheme(.light)
        }
    }
}

private struct MenuCard: Identifiable {
    let id: Int
    let dish: Dish
    let photo: DishPhoto?
}

private struct MenuSection: Identifiable {
    let id: String
    var cards: [MenuCard]
}

private struct MenuView: View {
    @AppStorage("tavue.clip.language") private var language = "English"
    @AppStorage("tavue.clip.aiProcessingConsent.v1") private var aiProcessingConsent = false
    @Environment(\.openURL) private var openURL
    @State private var showScanConsent = false
    @State private var cameraOpen = false
    @State private var busy = false
    @State private var pendingPhoto: Data?
    @State private var sessionId = ""
    @State private var scanLanguage = ""
    @State private var menuName: String?
    @State private var sections: [MenuSection] = []
    @State private var selected: MenuCard?
    @State private var photoJob: PhotoJob?
    @State private var photoAssets: [String?] = []
    @State private var pendingImages = 0
    @State private var error: String?
    @State private var cameraDenied = false
    private let accent = Color(red: 0.69, green: 0.26, blue: 0.20)
    private let paper = Color(red: 0.97, green: 0.95, blue: 0.92)
    private let languages = [
        ("English", "English"), ("Chinese (Simplified)", "简体中文"),
        ("Chinese (Traditional)", "繁體中文"), ("French", "Français"),
        ("Italian", "Italiano"), ("Spanish", "Español"),
        ("Japanese", "日本語"), ("Korean", "한국어"), ("Thai", "ไทย"),
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                header
                if sections.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Your menu, made clear.")
                            .font(.system(.largeTitle, design: .serif).weight(.semibold))
                            .accessibilityAddTraits(.isHeader)
                        Text("Photograph a menu to see translations and dish pictures.")
                            .foregroundStyle(.secondary)
                    }
                    .padding(22)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(.white, in: RoundedRectangle(cornerRadius: 22))
                }
                scanControls
                if !sections.isEmpty {
                    results
                }
            }
            .padding(18)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .background(paper.ignoresSafeArea())
        .task(id: photoJob?.id) {
            if let photoJob { await refreshPhotos(photoJob) }
        }
        .fullScreenCover(isPresented: $cameraOpen) {
            CameraPicker { image in
                cameraOpen = false
                if let image { prepareScan(image) }
            }
            .ignoresSafeArea()
        }
        .sheet(item: $selected) { card in
            NavigationStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if let photo = card.photo {
                            dishImage(photo, fullSize: true)
                            if let credit = photo.credit {
                                HStack(spacing: 8) {
                                    Link(credit.author, destination: credit.sourceUrl)
                                    Link(credit.license, destination: credit.licenseUrl)
                                    Text("Resized")
                                }
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            }
                        } else if let url = generatedURL(for: card) {
                            generatedImage(url, fullSize: true)
                        }
                        dishText(card.dish)
                    }.padding()
                }
                .navigationTitle("Dish")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { selected = nil }
                    }
                }
            }
            .tint(accent)
        }
        .alert("Camera access is off", isPresented: $cameraDenied) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Allow Tavue to use the camera in Settings, then try again.")
        }
        .alert("Before we analyse your menu", isPresented: $showScanConsent) {
            Button("Not now", role: .cancel) {}
            Button("Privacy policy") { openURL(MenuScanner.privacyURL) }
            Button("Continue") {
                aiProcessingConsent = true
                Task { await openCamera() }
            }
        } message: {
            Text("Tavue sends the menu photo to its service and Anthropic for translation. Google Gemini receives dish names and food details to create illustrations. The photo and your device identifier are not sent to Gemini.")
        }
    }

    private var header: some View {
        HStack {
            Image("TavueBrand")
                .resizable()
                .scaledToFit()
                .frame(width: 32, height: 32)
                .accessibilityHidden(true)
            Text("Tavue")
                .font(.system(.largeTitle, design: .serif).weight(.semibold))
                .accessibilityAddTraits(.isHeader)
            Spacer()
            Menu {
                ForEach(languages, id: \.0) { option in
                    Button(option.1) { language = option.0 }
                }
            } label: {
                Label(languages.first { $0.0 == language }?.1 ?? language, systemImage: "globe")
                    .font(.subheadline.weight(.semibold))
                    .padding(10)
                    .background(.white, in: Capsule())
            }
            .accessibilityHint("Translation language")
            .disabled(busy)
        }
        .tint(accent)
    }

    private var scanControls: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                if aiProcessingConsent { Task { await openCamera() } }
                else { showScanConsent = true }
            } label: {
                Label(sections.isEmpty ? "Scan a menu" : "Scan another menu", systemImage: "camera")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 42)
            }
            .buttonStyle(.borderedProminent)
            .tint(accent)
            .disabled(busy)
            if busy {
                ProgressView("Translating your menu…")
                    .tint(accent)
            } else if let error {
                Text(error).foregroundStyle(accent)
                if pendingPhoto != nil {
                    Button("Retry translation") {
                        if scanLanguage != language { sessionId = "scan-" + UUID().uuidString }
                        startScan()
                    }.tint(accent)
                }
            }
            Text("Photograph one page straight on. The photo is sent to Tavue to translate it.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    private var results: some View {
        LazyVStack(alignment: .leading, spacing: 14) {
            if let menuName, !menuName.isEmpty {
                Text(menuName)
                    .font(.system(.title, design: .serif))
                    .accessibilityAddTraits(.isHeader)
            }
            Text("AI-assisted. Confirm ingredients and allergens with restaurant staff.")
                .font(.caption)
                .foregroundStyle(.secondary)
            if pendingImages > 0 {
                Text("Creating dish illustrations · \(pendingImages)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            ForEach(sections) { section in
                Text(section.id)
                    .font(.system(.title2, design: .serif))
                    .accessibilityAddTraits(.isHeader)
                ForEach(section.cards) { card in
                    Button { selected = card } label: {
                        HStack(alignment: .top, spacing: 12) {
                            if let photo = card.photo { dishImage(photo, fullSize: false) }
                            else if let url = generatedURL(for: card) { generatedImage(url, fullSize: false) }
                            dishText(card.dish)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(13)
                        .background(.white, in: RoundedRectangle(cornerRadius: 16))
                    }.buttonStyle(.plain)
                }
            }
        }
    }

    private func dishText(_ dish: Dish) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(dish.original_name).font(.headline)
            if let translated = dish.translated_name, !translated.isEmpty,
               translated.caseInsensitiveCompare(dish.original_name) != .orderedSame {
                Text(translated).font(.subheadline).foregroundStyle(accent)
            }
            if let description = dish.description, !description.isEmpty {
                Text(description).font(.subheadline).foregroundStyle(.secondary)
            }
            if let price = dish.price, !price.isEmpty {
                Text(price).font(.subheadline.weight(.semibold))
            }
        }
        .multilineTextAlignment(.leading)
    }

    @ViewBuilder
    private func dishImage(_ photo: DishPhoto, fullSize: Bool) -> some View {
        if fullSize {
            Image(photo.asset)
                .resizable()
                .scaledToFit()
                .frame(maxWidth: .infinity, maxHeight: 440)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(alignment: .bottomTrailing) { photoBadge(generated: photo.credit == nil) }
        } else {
            Image(photo.asset)
                .resizable()
                .scaledToFill()
                .frame(width: 94, height: 85)
                .clipped()
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(alignment: .bottomTrailing) { photoBadge(generated: photo.credit == nil) }
                .accessibilityHidden(true)
        }
    }

    private func generatedURL(for card: MenuCard) -> URL? {
        guard photoAssets.indices.contains(card.id) else { return nil }
        return MenuScanner.photoURL(photoAssets[card.id])
    }

    private func generatedImage(_ url: URL, fullSize: Bool) -> some View {
        AsyncImage(url: url) { phase in
            if let image = phase.image {
                if fullSize {
                    image.resizable().scaledToFit()
                        .frame(maxWidth: .infinity, maxHeight: 440)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .overlay(alignment: .bottomTrailing) { photoBadge(generated: true) }
                } else {
                    image.resizable().scaledToFill()
                        .frame(width: 94, height: 85)
                        .clipped()
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                        .overlay(alignment: .bottomTrailing) { photoBadge(generated: true) }
                        .accessibilityHidden(true)
                }
            }
        }
    }

    private func photoBadge(generated: Bool) -> some View {
        Text(generated ? "AI" : "Reference")
            .font(.caption2.weight(.semibold))
            .foregroundStyle(.white)
            .padding(4)
            .background(.black.opacity(0.75), in: RoundedRectangle(cornerRadius: 4))
            .padding(5)
            .accessibilityLabel(generated ? "AI-generated illustration" : "Reference photo")
    }

    @MainActor
    private func refreshPhotos(_ job: PhotoJob) async {
        var pending = job.pending
        var delay = 1_500
        while pending > 0 && !Task.isCancelled {
            do {
                guard let status = try await MenuScanner.photoStatus(job.id),
                      !Task.isCancelled, photoJob?.id == job.id,
                      status.images.count == job.images.count else { return }
                photoAssets = status.images
                delay = pending == status.pending ? min(delay + 500, 5_000) : 1_500
                pending = status.pending
                pendingImages = pending
            } catch {
                delay = min(delay * 2, 20_000)
            }
            if pending > 0 { try? await Task.sleep(for: .milliseconds(delay)) }
        }
    }

    @MainActor
    private func openCamera() async {
        guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
            error = "The camera is unavailable on this device."
            return
        }
        let granted: Bool
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: granted = true
        case .notDetermined: granted = await AVCaptureDevice.requestAccess(for: .video)
        default: granted = false
        }
        if granted { cameraOpen = true } else { cameraDenied = true }
    }

    @MainActor
    private func prepareScan(_ image: UIImage) {
        let longestEdge = max(image.size.width, image.size.height)
        guard longestEdge > 0 else {
            error = ScanFailure.invalidPhoto.localizedDescription
            return
        }
        let factor = min(1, 1800 / longestEdge)
        let size = CGSize(width: max(1, image.size.width * factor), height: max(1, image.size.height * factor))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        pendingPhoto = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.82) { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        sessionId = "scan-" + UUID().uuidString
        startScan()
    }

    @MainActor
    private func startScan() {
        guard aiProcessingConsent, !busy, let pendingPhoto else { return }
        busy = true
        error = nil
        scanLanguage = language
        let requestedLanguage = language
        let requestId = sessionId
        Task {
            defer { busy = false }
            do {
                let scan = try await MenuScanner.scan(pendingPhoto, language: requestedLanguage, sessionId: requestId)
                let index = DishPhotos.shared
                let menu = index?.correct(scan) ?? scan
                let photos = index?.photos(for: menu.dishes)
                var groups: [MenuSection] = []
                for (position, dish) in menu.dishes.enumerated() {
                    let section = dish.category?.isEmpty == false ? dish.category! : "Menu"
                    let card = MenuCard(id: position, dish: dish, photo: photos?[position])
                    if let existing = groups.firstIndex(where: { $0.id == section }) {
                        groups[existing].cards.append(card)
                    } else {
                        groups.append(MenuSection(id: section, cards: [card]))
                    }
                }
                sections = groups
                menuName = menu.cuisine
                photoAssets = menu.photo_job?.images.count == menu.dishes.count ? menu.photo_job?.images ?? [] : []
                pendingImages = menu.photo_job?.pending ?? 0
                photoJob = menu.photo_job
                self.pendingPhoto = nil
            } catch let failure as ScanFailure {
                error = failure.localizedDescription
                if case .invalidPhoto = failure { self.pendingPhoto = nil }
            } catch {
                self.error = "Couldn’t connect to Tavue. Check your connection and try again."
            }
        }
    }
}

private struct CameraPicker: UIViewControllerRepresentable {
    let completion: (UIImage?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(completion: completion) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.cameraCaptureMode = .photo
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ picker: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let completion: (UIImage?) -> Void
        init(completion: @escaping (UIImage?) -> Void) { self.completion = completion }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { completion(nil) }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            completion(info[.originalImage] as? UIImage)
        }
    }
}
