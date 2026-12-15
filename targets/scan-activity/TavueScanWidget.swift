import ActivityKit
import SwiftUI
import WidgetKit

private typealias ScanContext = ActivityViewContext<TavueScanAttributes>
private let butter = Color(red: 1, green: 0.93, blue: 0.8)

private func label(_ context: ScanContext) -> String {
  let zh = context.attributes.chinese
  if context.state.ready { return zh ? "菜单已就绪" : "Menu ready" }
  if context.isStale { return zh ? "打开 Tavue 查看进度" : "Open Tavue to check" }
  if context.state.count == 0 { return zh ? "正在读取菜单" : "Reading menu" }
  return zh ? "已识别 \(context.state.count) 道菜" : "\(context.state.count) items found"
}

private struct ScanIcon: View {
  let context: ScanContext
  var body: some View {
    Image(systemName: context.state.ready ? "checkmark.circle.fill" : "fork.knife")
      .foregroundStyle(butter)
  }
}

@main
struct TavueScanWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: TavueScanAttributes.self) { context in
      HStack(spacing: 14) {
        ScanIcon(context: context).font(.title2)
        VStack(alignment: .leading, spacing: 3) {
          Text("Tavue").font(.headline).foregroundStyle(butter)
          Text(label(context)).font(.subheadline).foregroundStyle(.white)
        }
        Spacer()
        if !context.state.ready && !context.isStale {
          Text(context.attributes.started, style: .timer)
            .monospacedDigit().multilineTextAlignment(.trailing).frame(width: 76).foregroundStyle(butter)
        }
      }
      .padding(18)
      .activityBackgroundTint(Color(red: 0.17, green: 0.12, blue: 0.11))
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Label("Tavue", systemImage: "fork.knife").foregroundStyle(butter)
        }
        DynamicIslandExpandedRegion(.trailing) {
          if !context.isStale && !context.state.ready {
            Text(context.attributes.started, style: .timer).monospacedDigit().frame(width: 70)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text(label(context)).font(.headline).padding(.vertical, 5)
        }
      } compactLeading: {
        ScanIcon(context: context)
      } compactTrailing: {
        if context.isStale { Text("…") }
        else if context.state.count > 0 { Text("\(context.state.count)").monospacedDigit() }
        else { Text(context.attributes.started, style: .timer).monospacedDigit().frame(width: 42) }
      } minimal: {
        ScanIcon(context: context)
      }
      .keylineTint(butter)
    }
  }
}
