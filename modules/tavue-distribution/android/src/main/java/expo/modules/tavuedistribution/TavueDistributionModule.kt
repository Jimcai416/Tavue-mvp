package expo.modules.tavuedistribution

import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

// EAS assigns versionCode remotely. Read the installed APK, not the JS manifest.
class TavueDistributionModule : Module() {
  @Suppress("DEPRECATION")
  override fun definition() = ModuleDefinition {
    Name("TavueDistribution")
    AsyncFunction("installed") {
      val context = requireNotNull(appContext.reactContext)
      val modern = Build.VERSION.SDK_INT >= 28
      val flags = if (modern) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
      val info = context.packageManager.getPackageInfo(context.packageName, flags)
      val signatures = if (modern) info.signingInfo?.apkContentsSigners else info.signatures
      val signer = requireNotNull(signatures?.singleOrNull())
      val digest = MessageDigest.getInstance("SHA-256").digest(signer.toByteArray())
      mapOf(
        "versionCode" to info.versionCode,
        "certificate" to digest.joinToString("") { "%02x".format(it) }
      )
    }
  }
}
