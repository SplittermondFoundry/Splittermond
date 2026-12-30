import { elapsedCombatSeconds, secondsPerTick } from "module/worldTime/time";

// Pairs of sorted endpoints. A defeat can skip ticks between two recorded steps.
type RecordedTicks = readonly number[];
type TickMove = { id: string; from: number; to: number };
type InitiativeEdit = { editId?: string; editedTick?: number | null };
type TickDetails = {
    ranges: RecordedTicks | null;
    paidThrough?: number | null;
    stoppedAt?: number | null;
    edit?: TickMove | null;
    step?: (TickMove & { ranges: RecordedTicks; paidThrough: number | null }) | null;
};
type TickRecord = RecordedTicks | TickDetails | null;

// Foundry merges object flags. Clear fields that belonged to the previous change.
const cleared = { paidThrough: null, stoppedAt: null, edit: null, step: null };

export function isRecordedTicks(value: unknown): value is RecordedTicks {
    return (
        Array.isArray(value) &&
        value.length > 0 &&
        value.length % 2 === 0 &&
        value.every((tick, i) => Number.isSafeInteger(tick) && (!i || value[i - 1] < tick))
    );
}

function isTickMove(move: TickMove | null | undefined): move is TickMove {
    return (
        !!move &&
        typeof move.id === "string" &&
        Number.isSafeInteger(move.from) &&
        Number.isSafeInteger(move.to) &&
        move.from < move.to
    );
}

// A different combatant can briefly lead inside the gap without using any of the skipped ticks.
function withinOtherEdit(edit: TickMove, from: number, to: number, id?: string) {
    if (id === edit.id) return false;
    return Math.min(from, to) >= edit.from && Math.max(from, to) <= edit.to;
}

export function shouldReconcileTurn(
    { edit, paidThrough, original }: ReturnType<typeof tickState>,
    from: number | null | undefined,
    to: number,
    { editId, editedTick, combinedDefeat = false }: InitiativeEdit & { combinedDefeat?: boolean } = {}
) {
    if (!edit || from == null) return from !== to;
    if (from === to) {
        if (edit.id !== editId || editedTick == null) return false;
        // A temporary leader can hide a correction to the next turn. Ignore edits beyond the recorded ticks.
        const end = original ? original[original.length - 1] : edit.to;
        return combinedDefeat || (to < edit.to && Math.min(editedTick, end) !== Math.min(edit.to, end));
    }
    return !withinOtherEdit(edit, paidThrough ?? from, to, editId);
}

// Keep the original intervals for one reversible change. Existing gaps must survive its undo.
export function tickState(record: TickRecord) {
    const details: TickDetails =
        record && typeof record === "object" && "ranges" in record ? record : { ranges: record };
    const { edit: change, paidThrough, step } = details;
    const edit = isTickMove(change) ? change : null;
    const original = isRecordedTicks(details.ranges) ? details.ranges : null;
    const ranges = edit ? skipRecordedTicks(original, edit.from, edit.to) : original;
    return {
        original,
        ranges,
        edit,
        step:
            isTickMove(step) &&
            isRecordedTicks(step.ranges) &&
            (step.paidThrough == null || Number.isSafeInteger(step.paidThrough))
                ? step
                : null,
        paidThrough: paidThrough != null && Number.isSafeInteger(paidThrough) ? paidThrough : undefined,
    };
}

// Both clients use the accepted time delta. An undefined result leaves the entire flag intact.
export function roundTickChange(
    record: TickRecord,
    step: { id?: string; to: number; delta: number; defeated: boolean; rerollFrom?: number }
) {
    const { id, to, delta, defeated, rerollFrom } = step;
    const { ranges, edit, paidThrough, step: last } = tickState(record);
    if (!delta) {
        if (rerollFrom === to) return;
        if (rerollFrom == null || !Number.isSafeInteger(rerollFrom)) return ranges || edit || last ? null : undefined;
        return turnTickChange(record, rerollFrom, to);
    }
    const from = to - delta / secondsPerTick();
    // Undoing a replay leaves the earlier payment intact. A newly reached tick can still be trimmed.
    if (to < from && from === paidThrough) return ranges;

    // Recalculate a shortened step from its original start, even across a previously paid tick.
    const undo = last && last.id === id && last.to === from && last.from <= to && to < from ? last : null;
    const start = undo?.from ?? from;
    const previous = undo?.ranges ?? ranges;
    const paid = undo?.paidThrough ?? paidThrough;
    const next = start === to ? previous : recordedTickRange(previous, start, to, defeated);
    const end = previous?.[previous.length - 1];

    // Keep one step only when it changes an earlier interval or crosses a paid tick.
    const changed = end != null && start < end && to > start && next !== previous;
    const caughtUp = paid != null && start < paid && to >= paid;
    const outstanding = paid != null && to < paid ? paid : null;
    if (id && previous && (changed || caughtUp)) {
        return {
            ...cleared,
            ranges: next,
            paidThrough: outstanding,
            step: { id, from: start, to, ranges: previous, paidThrough: paid ?? null },
        };
    }
    if (defeated && to > start && paid == null && to === end) {
        return { ...cleared, ranges: next, paidThrough: to };
    }
    if (!last && !edit && next === ranges && (paid == null || outstanding != null)) return;
    if (outstanding != null) return { ...cleared, ranges: next, paidThrough: outstanding };
    return next;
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

export function unrecordedTurnChange(record: TickRecord, from: number | undefined, to: number) {
    const { paidThrough, ranges } = tickState(record);
    if (from === to) return ranges;
    if (from == null) return null;
    // Expiry and recovery while paused leave earlier, already played ticks refundable.
    if (to < from) return skipRecordedTicks(ranges, to, paidThrough ?? from);
    if (paidThrough != null && to < paidThrough) return;
    return skipRecordedTicks(ranges, paidThrough ?? from, to);
}

export function turnTickChange(
    record: TickRecord,
    from: number,
    to: number,
    { editId, editedTick, stopped }: InitiativeEdit & { stopped?: boolean } = {}
): TickRecord | undefined {
    const { original, ranges, edit, paidThrough, step } = tickState(record);
    // A temporary lead before another combatant's edit leaves its skipped interval reversible.
    if (!stopped && edit && to < edit.from && withinOtherEdit(edit, from, edit.from, editId)) {
        return { ...cleared, ranges: original, edit, paidThrough: edit.from };
    }
    const correcting = edit && edit.id === editId;
    if (correcting && from === to && editedTick != null && editedTick > edit.from) {
        return { ...cleared, ranges: original, edit: { ...edit, to: editedTick }, paidThrough: paidThrough ?? null };
    }
    const start = correcting ? edit.from : from;
    const previous = correcting ? original : ranges;
    const paid = paidThrough ?? start;
    const remaining = skipRecordedTicks(previous, paid, to);

    // A free rewind leaves the paid endpoint intact until play catches up or a recovery refunds it.
    const rewind =
        to < paid &&
        (paidThrough != null || previous?.some((tick, i) => i % 2 === 0 && tick < paid && previous[i + 1] > to));
    if (stopped || (rewind && (paidThrough == null || step || correcting))) {
        return { ...cleared, ranges: remaining, stoppedAt: stopped ? to : null, paidThrough: rewind ? paid : null };
    }
    if (editId && remaining !== previous) {
        // A rewind may have put the combatant before the first tick actually skipped by this edit.
        return { ...cleared, ranges: previous, edit: { id: editId, from: paid, to } };
    }
    if (step || edit || remaining !== previous || (paidThrough != null && to >= paid)) return remaining;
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
