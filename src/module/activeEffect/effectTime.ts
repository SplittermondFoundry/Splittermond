import type { ActiveEffectDurationData } from "module/api/ActiveEffect";
import { secondsPerTick } from "module/worldTime/time";

export function effectTime(
    duration: Pick<ActiveEffectDurationData, "units" | "value" | "expiry" | "seconds">,
    start: number,
    now: number
) {
    const { units, value, expiry } = duration;
    if (value === null || !Number.isFinite(value) || value <= 0) return null;
    const seconds = units === "rounds" ? value * secondsPerTick() : duration.seconds;
    if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;

    // The target tick still belongs to the effect until the end of that tick.
    const left = seconds - (now - start);
    const expired = units === "rounds" && expiry === "roundEnd" ? left < 0 : left <= 0;
    const secondsRemaining = Math.max(0, left);
    return { seconds, secondsRemaining, remaining: (secondsRemaining * value) / seconds, expired };
}
