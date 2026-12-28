import { elapsedCombatSeconds, secondsPerTick } from "module/worldTime/time";

// Pairs of sorted endpoints. A defeat can skip ticks between two recorded steps.
type RecordedTicks = readonly number[];

export function isRecordedTicks(value: unknown): value is RecordedTicks {
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.length % 2 === 0 &&
        value.every((tick, i) => Number.isSafeInteger(tick) && (!i || value[i - 1] < tick))
    );
}

// Both clients use the accepted time delta. An undefined result leaves the entire flag intact.
export function roundTickChange(
    previous: RecordedTicks | null,
    paidThrough: number | undefined,
    step: { to: number; delta: number; defeated: boolean; rerollFrom?: number }
) {
    const { to, delta, defeated, rerollFrom } = step;
    const from = delta ? to - delta / secondsPerTick() : null;
    const ranges =
        !delta && rerollFrom != null && Number.isSafeInteger(rerollFrom)
            ? freeTurnChange(previous, rerollFrom, to, paidThrough)
            : recordedTickRange(previous, from, to, delta, defeated);
    if (ranges === previous && (paidThrough == null || to < paidThrough)) return;
    return ranges;
}

export function recordedTickRange(
    previous: RecordedTicks | null,
    from: number | null,
    to: number | null,
    seconds: number,
    hasDefeated: boolean
): RecordedTicks | null {
    if (from === null || to === null) return null;
    if (from === to) return previous;
    if (!seconds) return null;
    if (!previous) return hasDefeated && to > from ? [from, to] : null;
    const last = previous[previous.length - 1];
    // Undoing a step during a partial return must not cancel the ticks still ahead.
    if (to < from && from < last) return previous;
    if (!hasDefeated && (to < from || to >= last)) return null;
    if (to < from) {
        if (to >= last) return previous;
        const remaining = previous.filter((tick) => tick < to);
        if (remaining.length % 2) remaining.push(to);
        return remaining.length ? remaining : null;
    }

    // Merge only the intervals reached by this step, including adjacent ones.
    let left = 0;
    while (left < previous.length && previous[left + 1] < from) left += 2;
    if (previous[left] <= from && to <= previous[left + 1]) return previous;
    let right = left;
    while (right < previous.length && previous[right] <= to) right += 2;
    return [
        ...previous.slice(0, left),
        Math.min(from, previous[left] ?? from),
        Math.max(to, previous[right - 1] ?? to),
        ...previous.slice(right),
    ];
}

// A direct edit can move the acting tick back without refunding any time.
// Keep the paid endpoint until play catches up or a recovery actually refunds it.
export function freeTurnChange(ranges: RecordedTicks | null, from: number, to: number, paidThrough?: number) {
    if (!ranges || from === to) return;
    const paid = paidThrough ?? from;
    if (to >= paid) return skipRecordedTicks(ranges, paid, to);
    if (paidThrough === undefined && ranges.some((start, i) => i % 2 === 0 && start < from && ranges[i + 1] > to)) {
        return { ranges, paidThrough: from };
    }
    return undefined;
}

// A free turn change after a rewind can skip part of the old timeline.
export function skipRecordedTicks(previous: RecordedTicks | null, from: number, to: number): RecordedTicks | null {
    if (!previous || from >= to) return previous;
    const remaining: number[] = [];
    let changed = false;
    for (let i = 0; i < previous.length; i += 2) {
        const start = previous[i];
        const end = previous[i + 1];
        if (end <= from || start >= to) {
            remaining.push(start, end);
            continue;
        }
        changed = true;
        if (start < from) remaining.push(start, from);
        if (end > to) remaining.push(to, end);
    }
    if (!changed) return previous;
    return remaining.length ? remaining : null;
}

export function defeatTimeDelta(range: RecordedTicks | null, from: number | null, to: number | null, pause: number) {
    if (!range || from === null || to === null || from >= pause || to >= pause) return 0;
    let seconds = 0;
    for (let i = 0; i < range.length; i += 2) {
        const clamp = (tick: number) => Math.min(range[i + 1], Math.max(range[i], tick));
        seconds += elapsedCombatSeconds(clamp(from), clamp(to), pause);
    }
    return seconds;
}
