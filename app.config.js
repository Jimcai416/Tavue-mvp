const appJson = require("./app.json");
const { withDangerousMod } = require("expo/config-plugins");
const plist = require("@expo/plist").default;
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");

const webBaseUrl = process.env.TAVUE_WEB_BASE_URL?.trim();
const photoPreviewOrigin = process.env.EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW;

function withClipPhotoPreview(config) {
  return withDangerousMod(config, ["ios", async (config) => {
    const file = path.join(config.modRequest.projectRoot, "targets", "clip", "Info.plist");
    const info = plist.parse(await readFile(file, "utf8"));
    if (photoPreviewOrigin) info.TavuePhotoPreviewOrigin = photoPreviewOrigin;
    else if ("TavuePhotoPreviewOrigin" in info) delete info.TavuePhotoPreviewOrigin;
    else return config;
    await writeFile(file, plist.build(info));
    return config;
  }]);
}

module.exports = {
  expo: {
    ...appJson.expo,
    plugins: [...appJson.expo.plugins, withClipPhotoPreview],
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
