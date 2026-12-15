import ActivityKit
import ExpoModulesCore
import Foundation

public final class TavueScanActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TavueScanActivity")

    AsyncFunction("setState") { (session: String, phase: String, count: Int, chinese: Bool) async throws in
      let active = Activity<TavueScanAttributes>.activities
      let now = Date()
      if phase == "cleanup" {
        for item in active where item.activityState == .stale || now.timeIntervalSince(item.attributes.started) > 300 {
          await item.end(nil, dismissalPolicy: .immediate)
        }
        return
      }
      let item = active.first { $0.attributes.session == session }
      let value = TavueScanAttributes.ContentState(count: max(0, count), ready: phase == "ready")
      let content = ActivityContent(state: value, staleDate: now.addingTimeInterval(120))
      if phase == "start" {
        guard item == nil, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let attributes = TavueScanAttributes(session: session, started: now, chinese: chinese)
        _ = try Activity.request(attributes: attributes, content: content, pushType: nil)
      } else if phase == "progress" {
        await item?.update(content)
      } else if phase == "ready" {
        await item?.end(content, dismissalPolicy: .after(now.addingTimeInterval(25)))
      } else if phase == "stop" {
        await item?.end(nil, dismissalPolicy: .immediate)
      }
    }
  }
}
