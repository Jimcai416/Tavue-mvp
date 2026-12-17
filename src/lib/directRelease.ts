export const downloadPage = "https://tavuelabs.com/android";
export type Installed = { versionCode: number; certificate: string };

export function newerRelease(value: unknown, installed: Installed): string | null {
  if (!value || typeof value !== "object") return null;
  const release = value as Record<string, unknown>;
  const digest = /^[a-f0-9]{64}$/;
  if (release.packageName !== "com.playbook.dishlens" ||
      !Number.isSafeInteger(installed.versionCode) || installed.versionCode <= 0 ||
      typeof release.versionCode !== "number" || !Number.isSafeInteger(release.versionCode) ||
      release.versionCode <= installed.versionCode || release.versionCode > 2100000000 ||
      !digest.test(installed.certificate) || release.certificate !== installed.certificate ||
      typeof release.sha256 !== "string" || !digest.test(release.sha256) ||
      typeof release.version !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(release.version)) return null;
  return release.version;
}
