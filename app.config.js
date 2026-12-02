const appJson = require("./app.json");
const { IOSConfig, withDangerousMod, withFinalizedMod } = require("expo/config-plugins");
const { XcodeProject } = require("@bacons/xcode");
const xcodeJson = require("@bacons/xcode/json");
const plist = require("@expo/plist").default;
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");

const webBaseUrl = process.env.TAVUE_WEB_BASE_URL?.trim();
const photoPreviewOrigin = process.env.EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW;

function withClipConfiguration(config) {
  config = withFinalizedMod(config, ["ios", async (config) => {
    const projectPath = IOSConfig.Paths.getPBXProjectPath(config.modRequest.projectRoot);
    const project = XcodeProject.open(projectPath);
    const clip = project.rootObject.props.targets.find(
      (target) => target.props.name === "TavueClip"
    );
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
    if (photoPreviewOrigin) info.TavuePhotoPreviewOrigin = photoPreviewOrigin;
    else delete info.TavuePhotoPreviewOrigin;
    await writeFile(file, plist.build(info));
    return config;
  }]);
}

module.exports = {
  expo: {
    ...appJson.expo,
    plugins: [...appJson.expo.plugins, withClipConfiguration],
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
