import { productionAccountChannel, productionFastScanOrigin, testAccountChannel } from "./accountChannel";
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { accountConfigured, currentAccountSession, watchAccountSession } from "./accountAuth";

const origin = process.env.EXPO_PUBLIC_TAVUE_FAST_SCAN_ALLOWANCE_ORIGIN;
export const fastScanAllowanceEnabled = (Platform.OS === "ios" || Platform.OS === "android") && accountConfigured
  && process.env.EXPO_PUBLIC_TAVUE_FAST_SCAN_ALLOWANCE_UI === "1"
  && ((testAccountChannel && /^https:\/\/[a-f0-9]{8}-dishlens-api\.jimcai416\.workers\.dev$/.test(origin ?? ""))
    || (productionAccountChannel && origin === productionFastScanOrigin));

export type FastScanAllowance =
  | { unlimited: true; dailyLimit: null; remaining: null; resetAt: null }
  | { unlimited: false; dailyLimit: number; remaining: number; resetAt: string; bonusRemaining?: number };

export function parseFastScanAllowance(value: unknown): FastScanAllowance | null {
  if (!value || typeof value !== "object") return null;
  const { unlimited, dailyLimit, remaining, resetAt, bonusRemaining } = value as Record<string, unknown>;
  if (unlimited === true && dailyLimit === null && remaining === null && resetAt === null)
    return { unlimited, dailyLimit, remaining, resetAt };
  if (unlimited !== false || typeof dailyLimit !== "number" || !Number.isSafeInteger(dailyLimit) ||
      typeof remaining !== "number" || !Number.isSafeInteger(remaining) ||
      dailyLimit < 1 || remaining < 0 || remaining > dailyLimit || typeof resetAt !== "string" ||
      !Number.isFinite(Date.parse(resetAt)) || Date.parse(resetAt) <= Date.now()) return null;
  return { unlimited, dailyLimit, remaining, resetAt, ...(typeof bonusRemaining === "number" && Number.isSafeInteger(bonusRemaining) && bonusRemaining >= 0 ? { bonusRemaining } : {}) };
}

export function useFastScanAllowance() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [revision, setRevision] = useState(0);
  const [value, setValue] = useState<{ owner: string; allowance: FastScanAllowance } | null>(null);
  const refresh = useCallback(() => {
    setValue(null);
    setRevision(previous => previous + 1);
  }, []);
  useEffect(() => {
    if (!fastScanAllowanceEnabled) return;
    let live = true;
    const subscription = AppState.addEventListener("change", state => { if (state === "active") refresh(); });
    let stop: (() => void) | undefined;
    try { stop = watchAccountSession(next => { if (live) setSession(next); }); }
    catch { /* Keep normal scanning available if account setup is unavailable. */ }
    void currentAccountSession().then(next => { if (live) setSession(current => current === undefined ? next : current); })
      .catch(() => { /* An unknown session is not proof the person is signed out. */ });
    return () => { live = false; stop?.(); subscription.remove(); };
  }, [refresh]);

  const token = session?.access_token;
  const owner = session?.user.id;
  useEffect(() => {
    if (!fastScanAllowanceEnabled || !token || !owner) return;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 7000);
    void fetch(origin + "/fast-scan/allowance", {
      headers: { Authorization: "Bearer " + token }, signal: controller.signal, redirect: "error",
    }).then(async res => res.ok ? parseFastScanAllowance(await res.json()) : null)
      .then(allowance => {
        if (!controller.signal.aborted) setValue(allowance ? { owner, allowance } : null);
      }).catch(() => {}).finally(() => clearTimeout(deadline));
    return () => { clearTimeout(deadline); controller.abort(); };
  }, [token, owner, revision]);
  const allowance = value && owner && value.owner === owner ? value.allowance : null;
  const resetAt = allowance?.resetAt;
  useEffect(() => {
    if (!resetAt) return;
    const timer = setTimeout(refresh, Math.max(30, Date.parse(resetAt) - Date.now() + 30));
    return () => clearTimeout(timer);
  }, [resetAt, refresh]);

  return { knownGuest: fastScanAllowanceEnabled && session === null, allowance, refresh } as const;
}
