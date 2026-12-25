import { registerStatusEventTiming } from "module/combat/initialTickCalculator";
import SplittermondCombat from "module/combat/combat";
import TickBarHud from "module/apps/tick-bar-hud/tick-bar-hud";
import type { FoundryCombatant } from "module/api/foundryTypes";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { foundryApi } from "module/api/foundryApi";

type EffectOptions = { render?: boolean };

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
    foundryApi.hooks.on("createActiveEffect", (effect: FoundryActiveEffect, options?: EffectOptions) =>
        updateCombatOrder(effect, true, options?.render)
    );
    foundryApi.hooks.on("deleteActiveEffect", (effect: FoundryActiveEffect, options?: EffectOptions) =>
        updateCombatOrder(effect, false, options?.render)
    );
    setTurnMarker(config);
}

function updateCombatOrder(effect: FoundryActiveEffect, defeated: boolean, render = true) {
    if (!effect.statuses.has(foundryApi.defeatedStatusId) || !effect.parent) return;

    const combats = foundryApi.combats;
    for (const combat of combats) {
        // The tracker updates one combatant's flag before the effect changes for all linked tokens.
        if (!combat.combatants.some((c) => c.actor === effect.parent && !c.defeated && c.isDefeated === defeated))
            continue;

        combat.setupTurns();
        if (!defeated && combat instanceof SplittermondCombat && combat.combatant?.actor === effect.parent)
            combat.restoreEarlierTick();
        if (!render) continue;
        for (const app of combats.apps) {
            // The tick bar already listens for effect changes.
            if (!(app instanceof TickBarHud) && "viewed" in app && app.viewed === combat) void app.render();
        }
    }
}

export function setTurnMarker(config: { fallbackTurnMarker: string }) {
    config.fallbackTurnMarker = "systems/splittermond/images/Blauer-Mond.png";
}
