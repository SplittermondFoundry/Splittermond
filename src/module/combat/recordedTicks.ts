import { elapsedCombatSeconds, secondsPerTick } from "module/worldTime/time";

// Pairs of sorted endpoints. A defeat can skip ticks between two recorded steps.
type RecordedTicks = readonly number[];
type TickDetails = {
    ranges: RecordedTicks | null;
    paidThrough?: number | null;
    stoppedAt?: number | null;
    edit?: { id: string; from: number; to: number } | null;
};
type TickRecord = RecordedTicks | TickDetails | null;

export function isRecordedTicks(value: unknown): value is RecordedTicks {
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.length % 2 === 0 &&
        value.every((tick, i) => Number.isSafeInteger(tick) && (!i || value[i - 1] < tick))
    );
}

// Keep the original intervals for one reversible dialog edit. Existing gaps must survive its undo.
export function tickState(record: TickRecord) {
    const details: TickDetails =
        record && typeof record === "object" && "ranges" in record ? record : { ranges: record };
    const { edit: change, paidThrough } = details;
    const edit =
        change && Number.isSafeInteger(change.from) && Number.isSafeInteger(change.to) && change.from < change.to
            ? change
            : null;
    const original = isRecordedTicks(details.ranges) ? details.ranges : null;
    const ranges = edit ? skipRecordedTicks(original, edit.from, edit.to) : original;
    return {
        original,
        ranges,
        edit,
        paidThrough: paidThrough != null && Number.isSafeInteger(paidThrough) ? paidThrough : undefined,
    };
}

// Both clients use the accepted time delta. An undefined result leaves the entire flag intact.
export function roundTickChange(
    record: TickRecord,
    step: { to: number; delta: number; defeated: boolean; rerollFrom?: number }
) {
    const { to, delta, defeated, rerollFrom } = step;
    const { ranges: previous, edit, paidThrough } = tickState(record);
    if (!delta) {
        if (rerollFrom === to) return;
        if (rerollFrom == null || !Number.isSafeInteger(rerollFrom)) return previous || edit ? null : undefined;
        return turnTickChange(record, rerollFrom, to);
    }
    const from = to - delta / secondsPerTick();
    // Undoing a replay leaves the earlier payment intact. A newly reached tick can still be trimmed.
    if (to < from && from === paidThrough) return previous;
    const ranges = recordedTickRange(previous, from, to, defeated);
    if (defeated && to > from && paidThrough == null && previous && to === previous[previous.length - 1]) {
        return { ranges, paidThrough: to, stoppedAt: null, edit: null };
    }
    if (!edit && ranges === previous && (paidThrough == null || to < paidThrough)) return;
    return ranges;
}

export function recordedTickRange(
    previous: RecordedTicks | null,
    from: number,
    to: number,
    hasDefeated: boolean
): RecordedTicks | null {
    if (!previous) return hasDefeated && to > from ? [from, to] : null;
    const last = previous[previous.length - 1];
    // Keep a recovered interval at its endpoint so the move handing off the turn can still be undone.
    if (!hasDefeated && Math.max(from, to) > last) return null;
    if (to < from) {
        if (!hasDefeated || from < last || to >= last) return previous;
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

export function turnTickChange(
    record: TickRecord,
    from: number,
    to: number,
    { editId, stopped }: { editId?: string; stopped?: boolean } = {}
): TickRecord | undefined {
    const { original, ranges, edit, paidThrough } = tickState(record);
    const correcting = edit && edit.id === editId && edit.to === from;
    const start = correcting ? edit.from : from;
    const previous = correcting ? original : ranges;
    const paid = paidThrough ?? start;
    const remaining = skipRecordedTicks(previous, paid, to);

    // A free rewind leaves the paid endpoint intact until play catches up or a recovery refunds it.
    const rewind =
        to < paid &&
        (paidThrough != null || previous?.some((tick, i) => i % 2 === 0 && tick < paid && previous[i + 1] > to));
    if (stopped || (rewind && paidThrough == null)) {
        return { ranges: remaining, stoppedAt: stopped ? to : null, paidThrough: rewind ? paid : null, edit: null };
    }
    if (editId && remaining !== previous) {
        // A rewind may have put the combatant before the first tick actually skipped by this edit.
        return { ranges: previous, edit: { id: editId, from: paid, to }, paidThrough: null, stoppedAt: null };
    }
    if (edit || remaining !== previous || (paidThrough != null && to >= paid)) return remaining;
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
