import { secondsPerTick } from "module/worldTime/time";

interface StatusTimer {
    start: number;
    seconds: number;
    interval: number | null;
    repeats: number | null;
}

// A time change covers (previous, now]. The last roundEnd tick can itself trigger an event.
export function statusEventSchedule({ start, seconds, interval, repeats }: StatusTimer, previous: number, now: number) {
    if (!interval || interval <= 0 || !Number.isFinite(interval)) return null;
    const period = interval * secondsPerTick();
    const times = Math.min(Math.floor(seconds / period), Math.floor(repeats ?? 90));
    if (!Number.isSafeInteger(times) || times <= 0) return null;
    const countAt = (time: number) => Math.min(times, Math.max(0, Math.floor((time - start) / period)));
    return { first: countAt(previous) + 1, last: countAt(now), times, interval, period };
}
