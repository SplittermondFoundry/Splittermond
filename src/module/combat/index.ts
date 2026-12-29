import { registerStatusEventTiming } from "module/combat/initialTickCalculator";
import SplittermondCombat from "module/combat/combat";
import type { FoundryCombatant } from "module/api/foundryTypes";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { foundryApi } from "module/api/foundryApi";
import { documentValidator, registerHook } from "module/hooks";

export const combatantsAddedHook = registerHook("splittermond.combatantsAdded", () => [
    documentValidator(SplittermondCombat),
]);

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
    foundryApi.hooks.on("applyTokenStatusEffect", (token: Token, status: string) => {
        if (status !== foundryApi.defeatedStatusId) return;
        // A timed effect can trigger this hook during actor.reset(). Let the clock change finish first.
        const actor = token.document.actor;
        queueMicrotask(() => updateCombatOrder(actor, { render: false }));
    });
    const hasDefeated = (effect: FoundryActiveEffect) => effect.statuses.has(foundryApi.defeatedStatusId);
    const onItem = (item: Item, options: EffectOptions) => {
        if (item.effects.some((effect) => effect.transfer && hasDefeated(effect)))
            updateCombatOrder(item.actor, options);
    };
    foundryApi.hooks.on("createItem", onItem);
    foundryApi.hooks.on("deleteItem", onItem);
    foundryApi.hooks.on("updateItem", (item: Item, _changes: object, options: EffectOptions) => onItem(item, options));

    const onEffect = (effect: FoundryActiveEffect, options: EffectOptions) => {
        // The parent actor finishes applying item effects after the effect hook, even without a token.
        if (effect.item) queueMicrotask(() => updateCombatOrder(effect.actor, options));
        else updateCombatOrder(effect.actor, options);
    };
    const toggle = (effect: FoundryActiveEffect, options: EffectOptions) => {
        if (hasDefeated(effect)) onEffect(effect, options);
    };
    foundryApi.hooks.on("createActiveEffect", toggle);
    foundryApi.hooks.on("deleteActiveEffect", toggle);
    foundryApi.hooks.on(
        "updateActiveEffect",
        (effect: FoundryActiveEffect, changes: object, options: EffectOptions) => {
            if ("statuses" in changes) onEffect(effect, options);
            else if ("disabled" in changes || "transfer" in changes) toggle(effect, options);
        }
    );
    setTurnMarker(config);
}

type EffectOptions = { render?: boolean };

export function updateCombatOrder(actor: Actor | null, options: EffectOptions & { fromWorldTime?: boolean } = {}) {
    if (!actor) return;
    let refreshTracker = false;
    for (const combat of foundryApi.combats) {
        if (!(combat instanceof SplittermondCombat)) continue;
        const defeated = combat.defeatedTurns;
        if (!defeated) continue;
        // The tracker writes the flag before the shared effect changes for all linked tokens.
        const changed = combat.combatants.find((c) => c.actor === actor && defeated.has(c) !== c.isDefeated);
        if (!changed) continue;
        const previousTick = combat.lastActingTick;
        combat.setupTurns();
        // The clock already changed and timed effects refresh the affected trackers together.
        if (options.fromWorldTime) continue;
        void combat.reconcileTurnChange(previousTick);
        if (!changed.token) refreshTracker = true;
    }
    // Foundry already refreshes the tracker for scene tokens.
    if (refreshTracker && options.render !== false) foundryApi.refreshCombatTracker(new Set([actor]));
}

export function setTurnMarker(config: { fallbackTurnMarker: string }) {
    config.fallbackTurnMarker = "systems/splittermond/images/Blauer-Mond.png";
}
