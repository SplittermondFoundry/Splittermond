import { setPreCreateItemHook } from "module/combat/initialTickCalculator";
import SplittermondCombat from "module/combat/combat";
import type { FoundryCombatant } from "module/api/foundryTypes";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { foundryApi } from "module/api/foundryApi";

export enum CombatPauseType {
    wait = 10000,
    keepReady = 20000,
}

export function combatantIsPaused(combatant: FoundryCombatant): boolean {
    return !!combatant.initiative && combatant.initiative >= CombatPauseType.wait;
}

export function initializeCombat(config: (typeof CONFIG)["Combat"]) {
    console.log("Splittermond | Initializing combat module");
    config.documentClass = SplittermondCombat;

    setPreCreateItemHook();
    foundryApi.hooks.on("deleteActiveEffect", restoreCombatOrder);
    setTurnMarker(config);
}

function restoreCombatOrder(effect: FoundryActiveEffect) {
    // The tracker clears the combatant flag while the actor's effect still makes isDefeated true.
    if (!effect.statuses.has(foundryApi.defeatedStatusId) || !effect.parent) return;

    const combats = foundryApi.combats;
    for (const combat of combats) {
        if (!combat.combatants.some((c) => c.actor === effect.parent && !c.isDefeated)) continue;

        combat.setupTurns();
        for (const app of combats.apps) {
            if ("viewed" in app && app.viewed === combat) void app.render();
        }
    }
}

export function setTurnMarker(config: { fallbackTurnMarker: string }) {
    config.fallbackTurnMarker = "systems/splittermond/images/Blauer-Mond.png";
}
