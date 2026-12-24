const LIVE_CONFIRMATION = "I_ACCEPT_PAID_AITUNNEL_CALLS";

/** Blocks accidental paid provider calls from ad-hoc manual scripts. */
export function requirePaidLiveRun(env: NodeJS.ProcessEnv = process.env) {
  if (env.AITUNNEL_LIVE !== "1") {
    throw new Error("Paid manual run blocked: set AITUNNEL_LIVE=1 after owner approval");
  }
  if (env.PANELTALE_LIVE_CONFIRM !== LIVE_CONFIRMATION) {
    throw new Error(`Paid manual run blocked: set PANELTALE_LIVE_CONFIRM=${LIVE_CONFIRMATION}`);
  }
}
