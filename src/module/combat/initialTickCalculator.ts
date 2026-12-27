import type SplittermondItem from "module/item/item";
import type { SplittermondActiveEffect } from "module/activeEffect/SplittermondActiveEffect";
import { foundryApi } from "module/api/foundryApi";
import type SplittermondCombat from "module/combat/combat";
import type { StatusEffectDataModel } from "module/item/dataModel/StatusEffectDataModel";
import { eventTiming } from "./worldTimeEvents";
import { secondsPerTick } from "module/worldTime/time";
import { isFirstActiveGM } from "module/util/foundryUserUtils";

function currentTick(item: Item) {
    const combat = foundryApi.getCombatForActor(item.actor) as SplittermondCombat | null;
    return combat?.started ? combat.currentTick : null;
}

function clockStart(tick: number | null, interval: number, startTick: number | null) {
    const offset = startTick != null && startTick > 0 ? startTick - (tick ?? 0) - interval : 0;
    return foundryApi.time.worldTime + offset * secondsPerTick();
}

export function registerStatusEventTiming() {
    foundryApi.hooks.on("preCreateItem", (item: SplittermondItem) => {
        if (!item.actor || item.type !== "statuseffect") return;
        const { interval, startTick } = (item.system as StatusEffectDataModel).combatEvent;
        if (!interval) return;
        const tick = currentTick(item);
        const first = tick == null ? startTick : tick + interval;
        // A single timer follows edits to its effect. Several bonuses share one stable event clock.
        const { effect, start, multiple } = eventTiming(item);
        let worldTimeStart = multiple ? start : null;
        if (!effect || startTick) worldTimeStart = clockStart(tick, interval, first);
        item.updateSource({
            flags: { splittermond: { lastStatusEvent: null } },
            system: { combatEvent: { startTick: first, worldTimeStart } },
        });
    });

    foundryApi.hooks.on("preUpdateItem", (item: Item, changes: Record<string, unknown>) => {
        if (!item.actor || item.type !== "statuseffect") return;
        const previous = (item.system as StatusEffectDataModel).combatEvent;
        const read = (key: string) => foundryApi.utils.resolveProperty(changes, "system.combatEvent." + key);
        const interval = read("interval");
        const tick = read("startTick");
        if (interval === undefined && tick === undefined) return;
        const period = interval === undefined ? previous.interval : Number(interval);
        if (!period || period <= 0) {
            changes["system.combatEvent.worldTimeStart"] = null;
            return;
        }
        const startTick = tick == null || tick === "" ? null : Number(tick);
        if (period === previous.interval && (tick === undefined || startTick === previous.startTick)) return;
        changes["system.combatEvent.worldTimeStart"] = clockStart(currentTick(item), period, startTick);
    });

    foundryApi.hooks.on("createActiveEffect", anchorSharedClock);
    foundryApi.hooks.on(
        "updateActiveEffect",
        (effect: SplittermondActiveEffect, changes: object, options: object, userId: string) => {
            if (
                "transfer" in changes ||
                foundryApi.utils.resolveProperty(changes, "flags.splittermond.durationMode") === "timed"
            )
                anchorSharedClock(effect, options, userId);
        }
    );

    // Existing status items may have only a combat tick. Start unanchored timers at load, without replaying past actions.
    foundryApi.hooks.once("ready", () => {
        if (!isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
        for (const actor of foundryApi.getAllActors()) {
            for (const item of actor.items) initializeClock(item);
        }
    });
}

function anchorSharedClock(effect: SplittermondActiveEffect, _options: object, userId: string) {
    if (userId !== foundryApi.currentUser.id || !effect.item || !effect.actor) return;
    if (effect.transfer && effect.durationMode === "timed") initializeClock(effect.item, effect);
}

function initializeClock(item: Item, added?: SplittermondActiveEffect) {
    if (item.type !== "statuseffect") return;
    const { interval, startTick, worldTimeStart } = (item.system as StatusEffectDataModel).combatEvent;
    if (!interval || worldTimeStart != null) return;
    const { multiple, start } = eventTiming(item, added);
    if (!multiple && (added || start !== undefined)) return;
    void item
        .update({ "system.combatEvent.worldTimeStart": start ?? clockStart(currentTick(item), interval, startTick) })
        .catch((error: unknown) => console.error("Splittermond | Failed to initialize status event", error));
}
