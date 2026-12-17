import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newerRelease } from "../src/lib/directRelease.ts";

const installed = { certificate: "a".repeat(64), versionCode: 9 };
const release = { ...installed, versionCode: 10, version: "2.0.1", packageName: "com.playbook.dishlens", sha256: "b".repeat(64) };

test("only offer newer, same-signer Tavue APKs, including patch rebuilds", () => {
  assert.equal(newerRelease(release, installed), "2.0.1");
  for (const values of [{versionCode:8}, {versionCode:9}, {versionCode:10.1}, {versionCode:"10"},
    {certificate:"b".repeat(64)}, {packageName:"com.other"}, {version:"click here"}, {sha256:""}]) {
    assert.equal(newerRelease({...release, ...values}, installed), null);
  }
  assert.equal(newerRelease(null, installed), null);
});

test("direct distribution stays isolated from Play and iOS", () => {
  const eas = JSON.parse(readFileSync(new URL("../eas.json", import.meta.url)));
  const profile = eas.build["android-direct"];
  assert.equal(profile.android.buildType, "apk");
  assert.equal(profile.extends, "production");
  assert.equal(eas.build.production.autoIncrement, true);
  assert.equal(profile.env.EXPO_PUBLIC_TAVUE_EMAIL_AUTH, "1");
  assert.equal(profile.env.EXPO_PUBLIC_APP_ENV, "production-accounts");
  assert.equal(profile.env.EXPO_PUBLIC_TAVUE_DIRECT_APK, "1");
  assert.equal(eas.submit["android-direct"], undefined);
  for (const [name, other] of Object.entries(eas.build)) {
    if (!name.startsWith("android-direct")) assert.equal(other.env?.EXPO_PUBLIC_TAVUE_DIRECT_APK, undefined);
  }
});

test("guest APK uses standard production routing without login or Fast Scan overrides", () => {
  const {build} = JSON.parse(readFileSync(new URL("../eas.json", import.meta.url)));
  const guest = build["android-direct-guest"];
  assert.equal(guest.extends, "production");
  assert.equal(guest.android.buildType, "apk");
  assert.equal(guest.env.EXPO_PUBLIC_TAVUE_DIRECT_APK, "1");
  assert.equal(guest.env.EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW, build["duo-gemini-preview"].env.EXPO_PUBLIC_TAVUE_PHOTO_PREVIEW);
  assert.equal(guest.env.EXPO_PUBLIC_TAVUE_FAST_SCAN_ACCOUNTS, undefined);
});
