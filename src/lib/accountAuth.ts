import { eraseAccountDishPhotos, photoRewardsEnabled } from "./photoRewards";
import "react-native-url-polyfill/auto";
import { AppState, Platform } from "react-native";
import { createClient, processLock, type Session } from "@supabase/supabase-js";
import * as Apple from "expo-apple-authentication";
import * as ExpoCrypto from "expo-crypto";
import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { accountPreferenceData, withAccountPreferences, type AccountPreferenceData } from "./accountPreferenceData";
import { getFoodProfile, saveFoodProfile } from "./preferences";
import { makeProfileUpdate, type AccountProfile } from "./accountProfileData";

import { isolatedAccountChannel, nativeGoogleAccountEnabled, productionAccountChannel } from "./accountChannel";

const projectUrl = process.env.EXPO_PUBLIC_TAVUE_SUPABASE_URL?.trim() ?? "";
const publishableKey = process.env.EXPO_PUBLIC_TAVUE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
export const accountConfigured = isolatedAccountChannel && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(projectUrl)
  && /^sb_publishable_[\w-]+$/.test(publishableKey);
export const cloudProfileEnabled = accountConfigured
  && process.env.EXPO_PUBLIC_TAVUE_CLOUD_PROFILE === "1";
export const ACCOUNT_REDIRECT = "com.playbook.dishlens.auth://callback";
// Do not reuse a TestFlight session when the same device installs the App Store build.
const storageKey = productionAccountChannel ? "tavue-production-account-v1" : "tavue-account-v1";
const secureOpts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const partSize = 1300;

type Manifest = { id: string; length: number };
async function manifest(key: string): Promise<Manifest | null> {
  try {
    const value = JSON.parse((await SecureStore.getItemAsync(key, secureOpts)) ?? "null");
    if (value && /^[0-9a-f-]{36}$/.test(value.id)
      && Number.isInteger(value.length) && value.length > 0 && value.length <= 64) return value;
  } catch {}
  return null;
}
function part(key: string, id: string, index: number) {
  return `${key}.${id}.${index}`;
}
async function clearParts(key: string, value: Manifest | null) {
  if (!value) return;
  await Promise.all(Array.from({ length: value.length }, (_, index) =>
    SecureStore.deleteItemAsync(part(key, value.id, index), secureOpts).catch(() => {})));
}
function withoutProviderCredentials(key: string, value: string) {
  if (key !== storageKey) return value;
  const session = JSON.parse(value);
  if (!session || typeof session !== "object") return value;
  delete session.provider_token;
  delete session.provider_refresh_token;
  return JSON.stringify(session);
}
const storage = {
  async getItem(key: string) {
    if (Platform.OS === "web") return window.sessionStorage.getItem(key);
    const entry = await manifest(key);
    if (!entry) return null;
    const parts = await Promise.all(Array.from({ length: entry.length }, (_, index) =>
      SecureStore.getItemAsync(part(key, entry.id, index), secureOpts)));
    return parts.some((piece) => piece === null) ? null : parts.join("");
  },
  async setItem(key: string, incoming: string) {
    const value = withoutProviderCredentials(key, incoming);
    if (Platform.OS === "web") { window.sessionStorage.setItem(key, value); return; }
    const previous = await manifest(key);
    const id = ExpoCrypto.randomUUID();
    // Encode first so each keychain chunk stays under the historical 2KB limit,
    // even for profiles with multibyte text. The manifest is published last.
    const encoded = encodeURIComponent(value);
    const pieces = encoded.match(new RegExp(`.{1,${partSize}}`, "g")) ?? [];
    if (!pieces.length || pieces.length > 64) throw new Error("Unexpected authentication storage size");
    const current = { id, length: pieces.length };
    try {
      const writes = await Promise.allSettled(pieces.map((piece, index) =>
        SecureStore.setItemAsync(part(key, id, index), piece, secureOpts)));
      if (writes.some((write) => write.status === "rejected")) throw new Error("Could not store authentication session");
      await SecureStore.setItemAsync(key, JSON.stringify(current), secureOpts);
    } catch (error) {
      await clearParts(key, current);
      throw error;
    }
    await clearParts(key, previous);
  },
  async removeItem(key: string) {
    if (Platform.OS === "web") { window.sessionStorage.removeItem(key); return; }
    const entry = await manifest(key);
    await SecureStore.deleteItemAsync(key, secureOpts);
    await clearParts(key, entry);
  },
};

const authStorage = {
  ...storage,
  async getItem(key: string) {
    const value = await storage.getItem(key);
    return value && Platform.OS !== "web" ? decodeURIComponent(value) : value;
  },
};

// Supabase otherwise falls back to plain PKCE on runtimes without WebCrypto.
// Expo supplies native SHA-256 and a secure random source for that runtime.
function ensureSecurePkce() {
  if (Platform.OS !== "web") {
    if (!globalThis.crypto) {
      Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true });
    }
    if (!globalThis.crypto.getRandomValues) {
      Object.defineProperty(globalThis.crypto, "getRandomValues", { value: ExpoCrypto.getRandomValues, configurable: true });
    }
    if (!globalThis.crypto.subtle) {
      Object.defineProperty(globalThis.crypto, "subtle", {
        value: {
          digest: (algorithm: string, data: BufferSource) => {
            if (algorithm !== "SHA-256") throw new Error("Unsupported digest algorithm");
            return ExpoCrypto.digest(ExpoCrypto.CryptoDigestAlgorithm.SHA256, data);
          },
        }, configurable: true,
      });
    }
  }
  if (!globalThis.crypto?.subtle?.digest || !globalThis.crypto?.getRandomValues || typeof TextEncoder === "undefined") {
    throw new Error("Secure sign-in is unavailable on this device");
  }
}

type AccountRow = AccountPreferenceData & { user_id: string };
type AccountDatabase = {
  public: {
    Tables: {
      account_preferences: { Row: AccountRow; Insert: AccountRow; Update: Partial<AccountRow>; Relationships: [] };
      account_profiles: {
        Row: AccountProfile & { user_id: string };
        Insert: { user_id: string } & Partial<AccountProfile>;
        Update: Partial<AccountProfile>; Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: {
      delete_tavue_account: { Args: Record<never, never>; Returns: undefined };
    };
  };
};
let client: ReturnType<typeof createClient<AccountDatabase>> | undefined;
function getClient() {
  if (!accountConfigured) throw new Error("Account service not configured");
  if (!client) {
    client = createClient<AccountDatabase>(projectUrl, publishableKey, {
      auth: {
        storage: authStorage, storageKey, flowType: "pkce", detectSessionInUrl: false,
        persistSession: true, autoRefreshToken: true, lock: processLock,
      },
    });
    if (Platform.OS === "ios") {
      Apple.addRevokeListener(() => { void client?.auth.signOut({ scope: "local" }).catch(() => {}); });
    }
    if (Platform.OS !== "web") {
      if (AppState.currentState === "active") void client.auth.startAutoRefresh();
      AppState.addEventListener("change", state => {
        if (state === "active") void client?.auth.startAutoRefresh();
        else void client?.auth.stopAutoRefresh();
      });
    }
  }
  return client;
}

function callbackCode(callback: URL, expected: URL) {
  if (callback.origin !== expected.origin || callback.protocol !== expected.protocol
    || callback.hostname !== expected.hostname || callback.pathname !== expected.pathname) {
    throw new Error("Unexpected account callback");
  }
  const code = callback.searchParams.get("code");
  if (!code || callback.searchParams.has("error")) throw new Error("Authentication not completed");
  const flowId = callback.searchParams.get("sb_flow_id") ?? callback.searchParams.get("flow_id");
  return { code, flowId: flowId ?? undefined };
}

let webCompletion: Promise<void> | undefined;
export function hasWebAccountReturn() {
  return accountConfigured && Platform.OS === "web" && typeof window !== "undefined"
    && new URL(window.location.href).searchParams.has("code");
}
export function finishWebAccountReturn() {
  if (webCompletion) return webCompletion;
  if (!hasWebAccountReturn()) return Promise.resolve();
  webCompletion ??= (async () => {
    const url = new URL(window.location.href);
    // Remove the short-lived code before any later telemetry/navigation.
    const clean = new URL(url.href);
    for (const field of ["code", "sb_flow_id", "flow_id", "error", "error_code", "error_description"]) clean.searchParams.delete(field);
    window.history.replaceState(window.history.state, "", clean.href);
    try {
      const { code, flowId } = callbackCode(url, clean);
      const { error } = await getClient().auth.exchangeCodeForSession(code, { flowId });
      if (error) throw error;
    } catch {
      throw new Error("Could not complete sign-in");
    }
  })();
  return webCompletion;
}

export async function signInWithAccountProvider(provider: "apple" | "google"): Promise<"complete" | "cancelled" | "redirect"> {
  const { auth } = getClient();
  if (provider === "google" && Platform.OS === "ios" && nativeGoogleAccountEnabled) {
    const google = requireOptionalNativeModule<{
      signIn(hashedNonce: string): Promise<{ idToken: string; accessToken: string } | null>;
    }>("TavueGoogleAuth");
    if (!google) throw new Error("Native Google sign-in is unavailable in this build");
    const nonce = ExpoCrypto.randomUUID();
    const hashedNonce = await ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.SHA256, nonce);
    const credential = await google.signIn(hashedNonce);
    if (!credential) return "cancelled";
    const { error } = await auth.signInWithIdToken({
      provider: "google",
      token: credential.idToken,
      access_token: credential.accessToken,
      nonce,
    });
    if (error) throw error;
    return "complete";
  }
  if (provider === "apple" && Platform.OS === "ios" && await Apple.isAvailableAsync()) {
    const nonce = ExpoCrypto.randomUUID();
    const hashedNonce = await ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.SHA256, nonce);
    try {
      const credential = await Apple.signInAsync({ requestedScopes: [Apple.AppleAuthenticationScope.EMAIL], nonce: hashedNonce });
      if (!credential.identityToken) throw new Error("Authentication not completed");
      const { error } = await auth.signInWithIdToken({ provider: "apple", token: credential.identityToken, nonce });
      if (error) throw error;
      return "complete";
    } catch (error) {
      if ((error as { code?: string })?.code === "ERR_REQUEST_CANCELED") return "cancelled";
      throw error;
    }
  }
  ensureSecurePkce();
  if (Platform.OS === "android") throw Error("provider_unavailable");
  const redirectTo = Platform.OS === "web" ? window.location.origin + window.location.pathname : ACCOUNT_REDIRECT;
  const { data, error } = await auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data.url) throw error ?? new Error("Authentication not available");
  if (Platform.OS === "web") { window.location.assign(data.url); return "redirect"; }
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== "success") return "cancelled";
  const { code, flowId } = callbackCode(new URL(result.url), new URL(redirectTo));
  const exchanged = await auth.exchangeCodeForSession(code, { flowId });
  if (exchanged.error) throw exchanged.error;
  return "complete";
}

type EmailCodePurpose = "signin" | "create" | "recover";

class PasswordFlowError extends Error {
  constructor(readonly code: "tavue_proof_expired" | "tavue_password_saved") {
    super(code);
  }
}

export async function sendAccountCode(email: string, purpose: EmailCodePurpose) {
  const auth = getClient().auth;
  const { error } = purpose === "recover"
    ? await auth.resetPasswordForEmail(email)
    : await auth.signInWithOtp({ email, options: { shouldCreateUser: purpose === "create" } });
  if (error) throw error;
}

export async function signInWithAccountPassword(email: string, password: string) {
  const { error } = await getClient().auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function verifyAccountPasswordCode(email: string, token: string, purpose: "create" | "recover") {
  if (!accountConfigured) throw new Error("Account service not configured");
  // A proof of email ownership must not sign the user into the rest of the app
  // until the chosen password has been saved. Keep this session memory-only.
  const isolated = createClient<AccountDatabase>(projectUrl, publishableKey, {
    auth: { storageKey: "tavue-password-proof", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await isolated.auth.verifyOtp({
    email, token, type: purpose === "recover" ? "recovery" : "email",
  });
  if (error || !data.session) throw error ?? new Error("Email proof unavailable");
  const expires = Date.now() + 600_000;
  let passwordSaved = false;
  return async (password: string) => {
    if (Date.now() >= expires) throw new PasswordFlowError("tavue_proof_expired");
    if (!passwordSaved) {
      const { error: updateError } = await isolated.auth.updateUser({ password });
      if (updateError) throw updateError;
      passwordSaved = true;
    }
    // Promote the verified session only after password save. Signing out the
    // isolated client would revoke these tokens; a second password login can
    // independently hit a rate limit and leave successful registration unclear.
    try {
      const { data: proof, error: proofError } = await isolated.auth.getSession();
      if (proofError || !proof.session) throw proofError ?? new Error();
      const { error: transferError, data } = await getClient().auth.setSession({
        access_token: proof.session.access_token,
        refresh_token: proof.session.refresh_token,
      });
      if (transferError || !data.session) throw transferError ?? new Error();
    } catch {
      throw new PasswordFlowError("tavue_password_saved");
    }
  };
}
export async function verifyAccountCode(email: string, token: string) {
  const { error } = await getClient().auth.verifyOtp({ email, token, type: "email" });
  if (error) throw error;
}
export async function currentAccountSession() {
  const { data, error } = await getClient().auth.getSession();
  if (error) throw error;
  return data.session;
}
export function watchAccountSession(fn: (session: Session | null) => void) {
  const { data } = getClient().auth.onAuthStateChange((_event, session) => fn(session));
  return () => data.subscription.unsubscribe();
}
export async function readAccountProfile(userId: string): Promise<AccountProfile | null> {
  const { data, error } = await getClient().from("account_profiles")
    .select("nickname,phone,avatar_jpeg,avatar_set").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data;
}
export async function saveAccountProfile(
  userId: string, nickname: string, phone: string, avatar: string | null, changedPhoto: boolean,
): Promise<AccountProfile> {
  const patch = makeProfileUpdate(nickname, phone, avatar, changedPhoto);
  const { data, error } = await getClient().from("account_profiles")
    .upsert({ user_id: userId, ...patch }, { onConflict: "user_id", defaultToNull: false })
    .select("nickname,phone,avatar_jpeg,avatar_set").single();
  if (error) throw error;
  return data;
}
export async function updateAccountNickname(nickname: string) {
  const { error } = await getClient().auth.updateUser({ data: { tavue_nickname: nickname.trim().slice(0, 40) } });
  if (error) throw error;
}
export async function signOutAccount() {
  const { error } = await getClient().auth.signOut({ scope: "local" });
  if (error) throw error;
}
export async function deleteAccount() {
  const client = getClient();
  if (photoRewardsEnabled) {
    const session = await currentAccountSession();
    if (!session?.access_token) throw Error("photo_sign_in_required");
    await eraseAccountDishPhotos(session.access_token);
  }
  const { error } = await client.rpc("delete_tavue_account");
  if (error) throw error;
  // The user no longer exists. Clear the local session even if upstream sign-out
  // rejects the removed identity. This does not touch local menus or preferences.
  await client.auth.signOut({ scope: "local" }).catch(() => {});
  await authStorage.removeItem(storageKey);
}
export async function saveAccountPreferences(userId: string) {
  const data = accountPreferenceData(await getFoodProfile());
  const { error } = await getClient().from("account_preferences").upsert({ user_id: userId, ...data });
  if (error) throw error;
}
export async function restoreAccountPreferences(userId: string) {
  const { data, error } = await getClient().from("account_preferences")
    .select("diet,prefer_spicy").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return false;
  const local = await getFoodProfile();
  await saveFoodProfile(withAccountPreferences(local, data));
  return true;
}
