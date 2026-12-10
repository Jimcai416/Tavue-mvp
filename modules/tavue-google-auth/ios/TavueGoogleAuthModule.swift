import ExpoModulesCore
import GoogleSignIn
import UIKit

// kGIDSignInErrorCodeCanceled from GIDSignIn.h; the ObjC enum is not imported under that name in Swift.
private let googleSignInCancelledCode = -5

public final class TavueGoogleAuthModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TavueGoogleAuth")

    AsyncFunction("signIn") { (hashedNonce: String, promise: Promise) in
      guard let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("ERR_GOOGLE_SIGN_IN_UNAVAILABLE", "Google sign-in is unavailable.")
        return
      }

      GIDSignIn.sharedInstance.signIn(
        withPresenting: presenter,
        hint: nil,
        additionalScopes: nil,
        nonce: hashedNonce
      ) { result, error in
        if let error = error as NSError? {
          if error.domain == kGIDSignInErrorDomain
              && error.code == googleSignInCancelledCode {
            promise.resolve(nil)
          } else {
            promise.reject("ERR_GOOGLE_SIGN_IN", "Google sign-in could not be completed.")
          }
          return
        }

        guard let user = result?.user, let idToken = user.idToken?.tokenString else {
          promise.reject("ERR_GOOGLE_SIGN_IN_TOKEN", "Google did not return an identity token.")
          return
        }

        promise.resolve(["idToken": idToken, "accessToken": user.accessToken.tokenString])
      }
    }.runOnQueue(.main)
  }
}

public final class TavueGoogleAuthSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    GIDSignIn.sharedInstance.handle(url)
  }
}
