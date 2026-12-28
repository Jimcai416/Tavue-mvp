import { WorkerEntrypoint } from "cloudflare:workers";
import { accountAuthConfiguration, accountIdentity } from "./scan-account-auth.mjs";
import { approvedCounter } from "./scan-account-stage-entry.mjs";
export { default, ScanCoordinator } from "./scan-account-stage-entry.mjs";

// Named service binding only. The public HTTP handler never dispatches to these methods.
async function target(env, user) {
  if (!accountAuthConfiguration(env)?.production || user.blocked || !user.verified || !user.email ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(user.id)) throw Error("Invalid account");
  const { subject, unlimited } = await accountIdentity(user.id, user.email, env, true);
  return { subject, unlimited, state: env.SCAN_ACCOUNT_STATE.getByName(subject) };
}

export class FastAdmin extends WorkerEntrypoint {
  async status(user, details) {
    const { state, subject, unlimited } = await target(this.env, user);
    const enabled = this.env.SCAN_PHOTO_REWARDS === "true";
    const approved = enabled ? await approvedCounter(this.env, subject)() : 0;
    const allowance = await state.inspectAllowance(approved, details);
    return { ...allowance, protected:unlimited, unlimited:unlimited || allowance.unlimited, photoEnabled: enabled };
  }

  async setUnlimited(user,input) {
    const { state, unlimited } = await target(this.env, user);
    if(unlimited) return {error:"protected"};
    const receipt=await state.setUnlimited(input);
    return receipt ? {receipt} : {error:"conflict"};
  }

  async grant(user, input) {
    const { state, unlimited } = await target(this.env, user);
    if (unlimited) return { error: "unlimited" };
    const receipt = await state.grantScans(input);
    return receipt ? { receipt } : { error: "conflict" };
  }
}
