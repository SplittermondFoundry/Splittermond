import { elapsedCombatSeconds } from "module/worldTime/time";

type RecordedTicks = readonly [number, number];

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
    if (previous && from >= previous[0] && from <= previous[1]) {
        // Keep the previous endpoint during a partial return. An explicit rewind shortens it.
        if (from < to && to < previous[1]) return previous;
        return hasDefeated && to > previous[0] ? [previous[0], to] : null;
    }
    return hasDefeated && to > from ? [from, to] : null;
}

export function defeatTimeDelta(range: RecordedTicks | null, from: number | null, to: number | null, pause: number) {
    if (!range || from === null || to === null || from >= pause || to >= pause) return 0;
    const clamp = (tick: number) => Math.min(range[1], Math.max(range[0], tick));
    return elapsedCombatSeconds(clamp(from), clamp(to), pause);
}
