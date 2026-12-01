import Foundation

struct ReferencePhoto: Decodable {
    let asset: String
    let author: String
    let license: String
    let licenseUrl: URL
    let sourceUrl: URL
    let names: [String]
    let proteins: [String]
}

struct DishPhoto {
    let asset: String
    let credit: ReferencePhoto?
}

struct DishPhotos: Decodable {
    struct Correction: Decodable {
        let variants: [String]
        let price: String
        let evidence: String?
        let dish: VerifiedDish
    }

    struct VerifiedDish: Decodable {
        let original_name: String
        let translated_name: String
        let description: String
    }

    let illustrated: [String: String]
    let references: [ReferencePhoto]
    let menuSignatures: [String]
    let spellingVariants: [String: String]
    let menuAnchors: [String]
    let corrections: [Correction]

    static let shared: DishPhotos? = {
        guard let url = Bundle.main.url(forResource: "DishPhotoIndex", withExtension: "json"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(Self.self, from: data)
    }()

    private static let priceSuffix = #"(?:\s*[,·:–—-]\s*|\s+)(?:[$€£]\s*\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s*(?:USD|CAD|GBP|EUR))\s*$"#
    private static let variants = #"\b(vegan|vegetarian|plant based|meatless|mock|deconstructed|fusion|style|inspired|substitute|without|no cheese|gluten free)\b|素食|纯素|純素|ヴィーガン|비건"#
    private static let proteins = [
        "chicken": #"\b(chicken|poulet|pollo)\b|鸡|雞|鶏"#,
        "beef": #"\b(beef|boeuf|bœuf|wagyu)\b|牛肉"#,
        "pork": #"\b(pork|porc|bacon|pancetta|guanciale|ham)\b|猪肉|豬肉|豚"#,
        "duck": #"\b(duck|canard)\b|鸭|鴨"#,
        "lamb": #"\b(lamb|mutton|agneau)\b|羊肉"#,
        "seafood": #"\b(shrimp|prawn|seafood|lobster|crab|salmon|tuna|fish|cod|eel)\b|虾|蝦|鱼|魚|蟹"#,
    ]

    private static func withoutPrice(_ name: String) -> String {
        name.replacingOccurrences(of: priceSuffix, with: "", options: [.regularExpression, .caseInsensitive])
    }

    private static func normalName(_ name: String, reference: Bool = false) -> String {
        var value = withoutPrice(name).folding(options: [.diacriticInsensitive, .widthInsensitive], locale: Locale(identifier: "en_US")).lowercased()
        if reference {
            value = value.replacingOccurrences(of: "['’]", with: "", options: .regularExpression)
        }
        return value.replacingOccurrences(of: reference ? #"[^\p{L}\p{N}]+"# : "[^a-z0-9]+", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func illustratedName(_ dish: Dish) -> String {
        let name = Self.normalName(dish.original_name)
        return spellingVariants[name] ?? name
    }

    func correct(_ menu: MenuScan) -> MenuScan {
        guard menu.dishes.count >= 24 else { return menu }
        let names = menu.dishes.map { Self.normalName($0.original_name) }
        let uniqueNames = Set(names)
        guard menuAnchors.filter({ uniqueNames.contains($0) }).count >= 8 else { return menu }
        var corrected = menu
        for correction in corrections {
            guard !uniqueNames.contains(Self.normalName(correction.dish.original_name)) else { continue }
            let candidates = names.indices.filter { correction.variants.contains(names[$0]) }
            guard candidates.count == 1, let index = candidates.first else { continue }
            let original = menu.dishes[index]
            let price = original.price?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let pricePattern = #"^\$?\s*"# + correction.price + #"(?:[.,]0{1,2})?$"#
            guard price.range(of: pricePattern, options: .regularExpression) != nil else { continue }
            if let evidence = correction.evidence {
                let notes = ([original.description ?? ""] + (original.ingredients ?? [])).joined(separator: " ")
                guard notes.range(of: evidence, options: [.regularExpression, .caseInsensitive]) != nil else { continue }
            }
            corrected.dishes[index].original_name = correction.dish.original_name
            corrected.dishes[index].translated_name = correction.dish.translated_name
            corrected.dishes[index].description = correction.dish.description
        }
        return corrected
    }

    func photos(for dishes: [Dish]) -> [DishPhoto?] {
        let names = Set(dishes.map(illustratedName))
        let useIllustrations = menuSignatures.filter { names.contains($0) }.count >= 3
        return dishes.map { dish in
            let name = illustratedName(dish)
            if useIllustrations && name == "soupe du jour" { return nil }
            let titles = [dish.original_name, dish.translated_name].compactMap { $0 }
            let words = titles.joined(separator: " ")
            let identity = titles.map { Self.normalName($0, reference: true) }
            let flags = dish.flags ?? []
            if !flags.contains("vegan"),
               words.range(of: Self.variants, options: [.regularExpression, .caseInsensitive]) == nil,
               let reference = references.first(where: { reference in
                   reference.names.contains(where: identity.contains)
                       && (!flags.contains("vegetarian") || reference.proteins.isEmpty)
                       && !Self.proteins.contains { protein, pattern in
                           words.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
                               && !reference.proteins.contains(protein)
                       }
               }) {
                return DishPhoto(asset: reference.asset, credit: reference)
            }
            guard useIllustrations, let asset = illustrated[name] else { return nil }
            return DishPhoto(asset: asset, credit: nil)
        }
    }
}
