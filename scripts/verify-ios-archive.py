#!/usr/bin/env python3
"""Guard the Tavue iOS IPA before uploading it to App Store Connect (macOS)."""
import argparse
import plistlib
import subprocess
import tempfile
import zipfile
from pathlib import Path

APP_ID = "com.playbook.dishlens"
CLIP_ID = APP_ID + ".clip"
REQUIRED_FRAMEWORKS = ("React", "ReactNativeDependencies", "hermesvm")


def info(bundle):
    with (bundle / "Info.plist").open("rb") as handle:
        return plistlib.load(handle)


def inspect_bundle(bundle, bundle_id, version, build):
    metadata = info(bundle)
    for key, expected in {
        "CFBundleIdentifier": bundle_id,
        "CFBundleShortVersionString": version,
        "CFBundleVersion": build,
    }.items():
        if str(metadata.get(key)) != expected:
            raise ValueError(f"{bundle.name}: {key} is {metadata.get(key)!r}; expected {expected!r}")
    frameworks = bundle / "Frameworks"
    binaries = [bundle / metadata["CFBundleExecutable"]]
    binaries.extend(fw / info(fw)["CFBundleExecutable"] for fw in frameworks.glob("*.framework"))
    missing = []
    for binary in binaries:
        lines = subprocess.check_output(["/usr/bin/otool", "-L", str(binary)], text=True).splitlines()
        for line in lines[1:]:
            dep = line.strip().partition(" (")[0]
            if dep.startswith("@rpath/") and ".framework/" in dep:
                if not (frameworks / dep.removeprefix("@rpath/")).is_file():
                    missing.append(f"{bundle.name}/{binary.name} loads missing library {dep}")
    if bundle_id == APP_ID:
        for name in REQUIRED_FRAMEWORKS:
            if not (frameworks / (name + ".framework") / name).is_file():
                missing.append(f"{bundle.name} is missing required framework {name}")
    return sorted(set(missing))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ipa", type=Path)
    parser.add_argument("version")
    parser.add_argument("build")
    args = parser.parse_args()
    try:
        with tempfile.TemporaryDirectory(prefix="tavue-ipa-check-") as tmp:
            with zipfile.ZipFile(args.ipa) as archive:
                archive.extractall(tmp)
            (app,) = (Path(tmp) / "Payload").glob("*.app")
            (clip,) = (app / "AppClips").glob("*.app")
            missing = inspect_bundle(app, APP_ID, args.version, args.build)
            missing += inspect_bundle(clip, CLIP_ID, args.version, args.build)
            if missing:
                raise ValueError("\n".join(missing))
            subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", str(app)], check=True)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"IPA blocked: {exc}\n")
    print(f"IPA OK: Tavue {args.version} ({args.build}), signed app and App Clip, all bundled framework links resolved.")


if __name__ == "__main__":
    main()
