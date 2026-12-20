import type SplittermondItem from "module/item/item";
import { foundryApi } from "module/api/foundryApi";
import type SplittermondCombat from "module/combat/combat";
import type { StatusEffectDataModel } from "module/item/dataModel/StatusEffectDataModel";
import { eventEffect } from "./worldTimeEvents";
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
        // Keep the editable combat tick, but anchor events without a timed effect to the world clock.
        const first = tick == null ? startTick : tick + interval;
        const worldTimeStart = eventEffect(item) && !startTick ? null : clockStart(tick, interval, first);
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
        const startTick = tick === undefined ? null : Number(tick);
        if (period === previous.interval && (tick === undefined || startTick === previous.startTick)) return;
        changes["system.combatEvent.worldTimeStart"] = clockStart(currentTick(item), period, startTick);
    });

    // Existing status items may have only a combat tick. Start unanchored timers at load, without replaying past actions.
    foundryApi.hooks.once("ready", () => {
        if (!isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
        for (const actor of foundryApi.getAllActors()) {
            for (const item of actor.items) {
                if (item.type !== "statuseffect" || eventEffect(item)?.worldTimeStart !== undefined) continue;
                const { interval, startTick, worldTimeStart } = (item.system as StatusEffectDataModel).combatEvent;
                if (interval && interval > 0 && worldTimeStart == null) {
                    void item
                        .update({
                            "system.combatEvent.worldTimeStart": clockStart(currentTick(item), interval, startTick),
                        })
                        .catch((error: unknown) =>
                            console.error("Splittermond | Failed to initialize status event", error)
                        );
                }
            }
        }
    });
}
