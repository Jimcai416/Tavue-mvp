import Foundation

struct MenuScan: Decodable {
    let cuisine: String?
    var dishes: [Dish]
}

struct Dish: Decodable {
    var original_name: String
    var translated_name: String?
    var description: String?
    var ingredients: [String]?
    var flags: [String]?
    let category: String?
    let price: String?
}

enum ScanFailure: LocalizedError {
    case emptyMenu, invalidPhoto, dailyLimit, unavailable

    var errorDescription: String? {
        switch self {
        case .emptyMenu: return "No dishes found. Try a straight-on photo of one menu page."
        case .invalidPhoto: return "This photo could not be read. Please take another."
        case .dailyLimit: return "The scan limit has been reached. Please try again later."
        case .unavailable: return "Tavue couldn’t translate this photo. Please try again."
        }
    }
}

enum MenuScanner {
    private static let endpoint = URL(string: "https://dishlens-api.jimcai416.workers.dev/scan")!

    private struct Page: Encodable {
        let base64: String
        let mediaType = "image/jpeg"
    }

    private struct Request: Encodable {
        let images: [Page]
        let targetLanguage: String
        let targetCurrency = "GBP"
        let scanSessionId: String
    }

    static func scan(_ jpeg: Data, language: String, sessionId: String) async throws -> MenuScan {
        let defaults = UserDefaults.standard
        let clientKey = "tavue.clip.client"
        let clientId = defaults.string(forKey: clientKey) ?? "tavue-clip-" + UUID().uuidString
        defaults.set(clientId, forKey: clientKey)

        var request = URLRequest(url: endpoint, timeoutInterval: 75)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(clientId, forHTTPHeaderField: "x-tavue-client")
        request.httpBody = try JSONEncoder().encode(Request(
            images: [Page(base64: jpeg.base64EncodedString())],
            targetLanguage: language,
            scanSessionId: sessionId
        ))

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let response = response as? HTTPURLResponse else { throw ScanFailure.unavailable }
        switch response.statusCode {
        case 200: break
        case 429: throw ScanFailure.dailyLimit
        case 400, 413, 422: throw ScanFailure.invalidPhoto
        default: throw ScanFailure.unavailable
        }
        let menu = try JSONDecoder().decode(MenuScan.self, from: data)
        guard !menu.dishes.isEmpty else { throw ScanFailure.emptyMenu }
        return menu
    }
}
