import { secondsPerTick } from "module/worldTime/time";

interface StatusTimer {
    start: number;
    seconds: number;
    interval: number | null;
    repeats: number | null;
}

// Decimal intervals can land a few floating-point steps either side of an exact tick or occurrence.
export function snapToInteger(value: number): number {
    const nearest = Math.round(value);
    return Math.abs(value - nearest) <= 4 * Number.EPSILON * Math.abs(value) ? nearest : value;
}

// A time change covers (previous, now]. The last roundEnd tick can itself trigger an event.
export function statusEventSchedule({ start, seconds, interval, repeats }: StatusTimer, previous: number, now: number) {
    if (!interval || interval <= 0 || !Number.isFinite(interval)) return null;
    const period = interval * secondsPerTick();
    const limit = snapToInteger(seconds / period);
    const times = Math.min(Math.floor(limit), repeats === -1 ? Infinity : Math.floor(repeats ?? 90));
    if (times <= 0 || (times !== Infinity && !Number.isSafeInteger(times))) return null;
    const countAt = (time: number) => Math.min(times, Math.max(0, Math.floor(snapToInteger((time - start) / period))));
    const first = countAt(previous) + 1;
    const last = countAt(now);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return null;
    return { first, last, times, interval, period, endsAtExpiry: Number.isFinite(limit) && times === limit };
}
