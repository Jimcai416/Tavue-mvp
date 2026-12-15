import ActivityKit
import Foundation

struct TavueScanAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    var count: Int
    var ready: Bool
  }
  var session: String
  var started: Date
  var chinese: Bool
}
