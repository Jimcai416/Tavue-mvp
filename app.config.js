const appJson = require("./app.json");
const { IOSConfig, withDangerousMod, withFinalizedMod, withInfoPlist, withPodfile } = require("expo/config-plugins");
const { XcodeProject } = require("@bacons/xcode");
const xcodeJson = require("@bacons/xcode/json");
const plist = require("@expo/plist").default;
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");

const betaVersion = process.env.TAVUE_INTERNAL_VERSION?.trim();
const webBaseUrl = process.env.TAVUE_WEB_BASE_URL?.trim();
const photoPreviewOrigin = process.env.EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW;
const releaseWithAccounts = process.env.EXPO_PUBLIC_APP_ENV === "production-accounts";
const stagingAccountUrl = "https://jwrrtjunuhnmignqyevd.supabase.co";
const accountUrl = process.env.EXPO_PUBLIC_TAVUE_SUPABASE_URL?.trim();
if (releaseWithAccounts) {
  const requiredFlags = ["EXPO_PUBLIC_TAVUE_EMAIL_AUTH", "EXPO_PUBLIC_TAVUE_NATIVE_GOOGLE",
    "EXPO_PUBLIC_TAVUE_CLOUD_PROFILE", "EXPO_PUBLIC_TAVUE_FAST_SCAN_ACCOUNTS",
    "EXPO_PUBLIC_TAVUE_FAST_SCAN_ALLOWANCE_UI", "EXPO_PUBLIC_TAVUE_SCAN_TEXT_FIRST", "EXPO_PUBLIC_TAVUE_COMPACT_SCAN"];
  const muffinBeta = ["2.0.0", "2.0.1"].includes(betaVersion) && process.env.TAVUE_MUFFIN_BETA === "1";
  if ((!muffinBeta && betaVersion !== "1.3.1") ||
      (process.env.EXPO_PUBLIC_TAVUE_MENU_TRANSLATION_ORIGIN &&
       process.env.EXPO_PUBLIC_TAVUE_MENU_TRANSLATION_ORIGIN !== "https://tavue-menu-translation.jimcai416.workers.dev") ||
      !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(accountUrl ?? "") ||
      accountUrl !== "https://rmklwaxofmdtwdxbfcht.supabase.co" || accountUrl !== process.env.EXPO_PUBLIC_TAVUE_PRODUCTION_SUPABASE_URL?.trim() ||
      !/^sb_publishable_[\w-]+$/.test(process.env.EXPO_PUBLIC_TAVUE_SUPABASE_PUBLISHABLE_KEY ?? "") ||
      process.env.EXPO_PUBLIC_TAVUE_INTERNAL_SCAN_ORIGIN !== "https://tavue-fast-scan.jimcai416.workers.dev" ||
      process.env.EXPO_PUBLIC_TAVUE_FAST_SCAN_ALLOWANCE_ORIGIN !== "https://tavue-fast-scan.jimcai416.workers.dev" ||
      photoPreviewOrigin !== "https://tavue-fast-scan-photos.jimcai416.workers.dev" ||
      requiredFlags.some(flag => process.env[flag] !== "1") ||
      ["EXPO_PUBLIC_TAVUE_CITY_RECOMMENDATIONS","EXPO_PUBLIC_TAVUE_BRANDED_SHARE","EXPO_PUBLIC_TAVUE_CITY_SHARE_ORIGIN"]
        .some(flag => !!process.env[flag])) {
    throw new Error("Production Tavue account build blocked: check isolated account/scan settings and remove city and sharing flags.");
  }
}
// The App Clip does not run iPhone crop hints; keep its established scanner.
const clipPhotoPreviewOrigin = (releaseWithAccounts || process.env.EXPO_PUBLIC_APP_ENV === "testflight-accounts")
  && process.env.EXPO_PUBLIC_TAVUE_COMPACT_SCAN === "1"
  ? "https://tavue-gemini-preview.jimcai416.workers.dev" : photoPreviewOrigin;

const nativeGoogleEnabled =
  process.env.EXPO_PUBLIC_TAVUE_NATIVE_GOOGLE === "1" &&
  (releaseWithAccounts || accountUrl === stagingAccountUrl);
const googleIosClientId =
  "183390382569-9trqas0lb76c89apovrnb8g890ggsvu9.apps.googleusercontent.com";
const googleServerClientId =
  "183390382569-u4hcmobo0u71lgh2t2s3mq4l303d62vt.apps.googleusercontent.com";

function withNativeGoogle(config) {
  config = withPodfile(config, (config) => {
    const contents = config.modResults.contents;
    const anchor = /^(\s*)use_expo_modules!\s*$/m;
    if (!anchor.test(contents)) throw new Error("Cannot configure Google Sign-In CocoaPods modules");
    config.modResults.contents = contents.replace(anchor, (_, indent) =>
      indent + "pod 'GoogleUtilities', :modular_headers => true\n" +
      indent + "pod 'RecaptchaInterop', :modular_headers => true\n" +
      indent + "use_expo_modules!\n");
    return config;
  });
  return withInfoPlist(config, (config) => {
    const plist = config.modResults;
    plist.GIDClientID = googleIosClientId;
    plist.GIDServerClientID = googleServerClientId;
    const reversedClientId = googleIosClientId.split(".").reverse().join(".");
    const existing = plist.CFBundleURLTypes ?? [];
    if (!existing.some((type) => type.CFBundleURLSchemes?.includes(reversedClientId))) {
      plist.CFBundleURLTypes = [...existing, { CFBundleURLSchemes: [reversedClientId] }];
    }
    return config;
  });
}


function withClipConfiguration(config) {
  config = withFinalizedMod(config, ["ios", async (config) => {
    const projectPath = IOSConfig.Paths.getPBXProjectPath(config.modRequest.projectRoot);
    const project = XcodeProject.open(projectPath);
    const clip = project.rootObject.props.targets.find(
      (target) => target.props.name === "TavueClip"
    );
    const widget = project.rootObject.props.targets.find(target => target.props.name === "TavueScanActivity");
    if (!widget) throw new Error("TavueScanActivity target was not generated");
    widget.setBuildSetting("MARKETING_VERSION", config.version);
    widget.setBuildSetting("CURRENT_PROJECT_VERSION", IOSConfig.Version.getBuildNumber(config));
    if (!clip) throw new Error("TavueClip target was not generated");

    // EAS writes the remote build number to both plists after prebuild.
    // Build the Clip with that explicit plist so Xcode does not overwrite the version.
    clip.setBuildSetting("GENERATE_INFOPLIST_FILE", "NO");
    await writeFile(projectPath, xcodeJson.build(project.toJSON()));
    return config;
  }]);

  return withDangerousMod(config, ["ios", async (config) => {
    const file = path.join(config.modRequest.projectRoot, "targets", "clip", "Info.plist");
    const info = plist.parse(await readFile(file, "utf8"));
    info.CFBundleVersion = IOSConfig.Version.getBuildNumber(config);
    if (clipPhotoPreviewOrigin) info.TavuePhotoPreviewOrigin = clipPhotoPreviewOrigin;
    else delete info.TavuePhotoPreviewOrigin;
    await writeFile(file, plist.build(info));
    return config;
  }]);
}

module.exports = {
  expo: {
    ...appJson.expo,
    ios: { ...appJson.expo.ios, infoPlist: { ...appJson.expo.ios.infoPlist, NSSupportsLiveActivities: true } },
    ...(["2.0.0", "2.0.1"].includes(betaVersion) && process.env.TAVUE_MUFFIN_BETA === "1" ? {
      icon: "./assets/brand/muffin-icon.png",
      splash: { ...appJson.expo.splash, image: "./assets/brand/muffin-icon.png", backgroundColor: "#FFF8E9" },
    } : {}),
    ...(betaVersion ? { version: betaVersion } : {}),
    plugins: [...appJson.expo.plugins,
      ["expo-localization", { supportedLocales: { ios: ["en", "zh-Hans", "zh-Hant", "fr", "it", "es", "ja", "ko", "th"] } }], withClipConfiguration, ...(nativeGoogleEnabled ? [withNativeGoogle] : [])],
    ...(webBaseUrl
      ? {
          experiments: {
            ...(appJson.expo.experiments ?? {}),
            baseUrl: webBaseUrl,
          },
        }
      : {}),
  },
};
