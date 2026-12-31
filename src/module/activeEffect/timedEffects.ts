import { foundryApi } from "module/api/foundryApi";
import { SplittermondActiveEffect } from "./SplittermondActiveEffect";
import { isFirstActiveGM } from "module/util/foundryUserUtils";
import { effectTime } from "./effectTime";
import { refreshEffectDisplays } from "./sheets/refreshEffectDisplays";
import { dispatchStatusEvents } from "module/combat/worldTimeEvents";
import { updateCombatOrder } from "module/combat";

export function registerTimedEffects(): void {
    foundryApi.hooks.on(
        "preCreateActiveEffect",
        (effect: SplittermondActiveEffect, data: { start?: { time?: number } | null }) => {
            if (data.start?.time == null) effect.initializeTiming();
        }
    );
    // Creating an item with embedded effects bypasses preCreateActiveEffect.
    foundryApi.hooks.on("preCreateItem", (item: Item) => {
        if (!item.actor) return;
        for (const effect of item.effects) {
            if (effect instanceof SplittermondActiveEffect && effect.worldTimeStart === undefined)
                effect.initializeTiming();
        }
    });
    foundryApi.hooks.on(
        "preUpdateActiveEffect",
        (effect: SplittermondActiveEffect, changes: Record<string, unknown>) => {
            if (!effect.actor || (effect.item && !(changes.transfer ?? effect.transfer))) return;
            const mode = foundryApi.utils.resolveProperty(changes, "flags.splittermond.durationMode");
            const startsTiming = mode === "timed" && effect.durationMode !== "timed";
            const startsTransfer =
                changes.transfer === true && !effect.transfer && (mode ?? effect.durationMode) === "timed";
            if ((startsTiming || startsTransfer) && !("start" in changes)) {
                Object.assign(changes, effect.timingStart());
            }
        }
    );
    foundryApi.hooks.once("ready", () => {
        let previous = foundryApi.time.worldTime;
        foundryApi.hooks.on("updateWorldTime", () => {
            const now = foundryApi.time.worldTime;
            if (now === previous) return;
            refreshTimedEffects(previous, now);
            previous = now;
        });
    });
}

function refreshTimedEffects(previous: number, now: number) {
    const actors = foundryApi.getAllActors().filter((actor) => actor.items.size || actor.effects.size);
    const changedActors = new Set<Actor>();
    const changedEffects = new Map<string, SplittermondActiveEffect>();
    for (const actor of actors) {
        let reset = false;
        let defeatChanged = false;
        let refresh = false;
        for (const effect of actor.allApplicableEffects()) {
            if (!(effect instanceof SplittermondActiveEffect) || effect.durationMode !== "timed") continue;
            const start = effect.worldTimeStart;
            if (start === undefined) continue;
            const duration = effect.updateDuration();
            const before = effectTime(duration, start, previous);
            if (!before) continue;
            const crossed = before.expired !== duration.expired;
            if (crossed && !effect.disabled && !effect.isSuppressedByItem) {
                reset = true;
                defeatChanged ||= effect.statuses.has(foundryApi.defeatedStatusId);
            }
            if (crossed || before.secondsRemaining !== duration.secondsRemaining) {
                changedEffects.set(effect.uuid, effect);
                refresh = true;
            }
        }
        if (reset) {
            actor.reset();
            if (defeatChanged) updateCombatOrder(actor, { fromWorldTime: true });
            changedActors.add(actor);
        }
        if (refresh && actor.sheet?.rendered) void actor.sheet.render();
    }
    if (changedEffects.size) refreshEffectDisplays(changedEffects);
    if (changedActors.size) foundryApi.refreshCombatTracker(changedActors);
    if (now > previous && isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) {
        dispatchStatusEvents(actors, previous, now);
    }
}
