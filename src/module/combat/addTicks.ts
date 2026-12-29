import type SplittermondActor from "module/actor/actor";
import { askUserForTickAddition } from "module/combat/TickAdditionDialog";
import { foundryApi } from "module/api/foundryApi";
import type { FoundryCombatant } from "module/api/foundryTypes";
import { CombatPauseType } from "module/combat";
import SplittermondCombat from "module/combat/combat";

export interface AddTicksOptions {
    message?: string;
    askPlayer?: boolean;
    requireUniqueCombatant?: boolean;
}

const pending = new WeakMap<FoundryCombatant, Promise<boolean>>();

/** Returns whether the requested ticks were actually added. */
export async function addTicks(actor: SplittermondActor, ticksToAdd: number, options: AddTicksOptions = {}) {
    if (ticksToAdd <= 0) return false;

    const combatant = options.requireUniqueCombatant
        ? foundryApi.getUniqueCombatantForActor(actor)
        : foundryApi.combat?.combatants.find((entry) => foundryApi.isCombatantForActor(entry, actor));
    if (combatant?.initiative == null) return false;

    const ticks =
        options.askPlayer === false
            ? Math.round(ticksToAdd)
            : await askUserForTickAddition(ticksToAdd, options.message ?? "");
    if (ticks <= 0) return false;

    // Two cards must not both calculate the next tick from the same initiative.
    const previous = pending.get(combatant);
    const apply = () => advance(combatant, ticks);
    const booking = previous ? previous.then(apply, apply) : apply();
    pending.set(combatant, booking);
    try {
        return await booking;
    } finally {
        if (pending.get(combatant) === booking) pending.delete(combatant);
    }
}

async function advance(combatant: FoundryCombatant, ticks: number) {
    const combat = combatant.combat;
    if (!(combat instanceof SplittermondCombat) || combatant.initiative == null) return false;
    const target = Math.round(combatant.initiative) + ticks;
    if (target >= CombatPauseType.wait) return false;

    // Combatants sharing a tick are ordered by fractional initiative.
    const reachedTarget = () => combatant.initiative != null && Math.round(combatant.initiative) === target;
    try {
        await combat.setInitiative(combatant.id, target);
    } catch (error) {
        // setInitiative also advances the round. A failure after the write must not charge the card again.
        if (!reachedTarget()) throw error;
        console.error("Splittermond | Combat update failed after adding ticks", error);
    }
    return reachedTarget();
}
