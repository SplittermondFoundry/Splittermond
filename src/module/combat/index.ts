import { registerStatusEventTiming } from "module/combat/initialTickCalculator";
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

    registerStatusEventTiming();
    const toggle = (effect: FoundryActiveEffect, options: EffectOptions) => {
        if (effect.statuses.has(foundryApi.defeatedStatusId)) updateCombatOrder(effect, options);
    };
    foundryApi.hooks.on("createActiveEffect", toggle);
    foundryApi.hooks.on("deleteActiveEffect", toggle);
    foundryApi.hooks.on(
        "updateActiveEffect",
        (effect: FoundryActiveEffect, changes: object, options: EffectOptions) => {
            if ("statuses" in changes) updateCombatOrder(effect, options);
            else if ("disabled" in changes) toggle(effect, options);
        }
    );
    setTurnMarker(config);
}

type EffectOptions = { render?: boolean };

function updateCombatOrder(effect: FoundryActiveEffect, options: EffectOptions = {}) {
    if (!effect.parent) return;
    for (const combat of foundryApi.combats) {
        if (!(combat instanceof SplittermondCombat)) continue;
        const defeated = combat.defeatedTurns;
        if (!defeated) continue;
        // The tracker writes the flag before the shared effect changes for all linked tokens.
        const changed = combat.combatants.find((c) => c.actor === effect.parent && defeated.has(c) !== c.isDefeated);
        if (!changed) continue;
        const previousTick = combat.currentTick;
        combat.setupTurns();
        void combat.reconcileDefeat(previousTick);
        // Foundry already refreshes the tracker for scene tokens.
        if (options.render !== false && !changed.token && changed.actor) {
            foundryApi.refreshCombatTracker(new Set([changed.actor]));
        }
    }
}

export function setTurnMarker(config: { fallbackTurnMarker: string }) {
    config.fallbackTurnMarker = "systems/splittermond/images/Blauer-Mond.png";
}
