// Test and public builds are allowed to talk to different account projects.
// The project ID is public; never include provider/admin secrets in Expo env.
export const stagingAccountOrigin = "https://jwrrtjunuhnmignqyevd.supabase.co";
export const expectedProductionAccountOrigin = "https://rmklwaxofmdtwdxbfcht.supabase.co";
export const productionFastScanOrigin = "https://tavue-fast-scan.jimcai416.workers.dev";
export const productionFastPhotoOrigin = "https://tavue-fast-scan-photos.jimcai416.workers.dev";
export const appChannel = process.env.EXPO_PUBLIC_APP_ENV;
const projectUrl = process.env.EXPO_PUBLIC_TAVUE_SUPABASE_URL?.trim() ?? "";
const productionAccountOrigin = process.env.EXPO_PUBLIC_TAVUE_PRODUCTION_SUPABASE_URL?.trim() ?? "";

export const testAccountChannel = appChannel === "testflight-accounts" &&
  projectUrl === stagingAccountOrigin;
export const productionAccountChannel = appChannel === "production-accounts" &&
  /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(productionAccountOrigin) &&
  productionAccountOrigin === expectedProductionAccountOrigin && projectUrl === productionAccountOrigin;
export const isolatedAccountChannel = testAccountChannel || productionAccountChannel;

// Both approved iOS account projects use native Google ID-token exchange.
export const nativeGoogleAccountEnabled = isolatedAccountChannel &&
  process.env.EXPO_PUBLIC_TAVUE_NATIVE_GOOGLE === "1";
