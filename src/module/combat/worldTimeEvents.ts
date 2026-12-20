import { SplittermondActiveEffect } from "module/activeEffect/SplittermondActiveEffect";
import { foundryApi } from "module/api/foundryApi";
import type { StatusEffectDataModel } from "module/item/dataModel/StatusEffectDataModel";
import { prepareStatusEffectMessage } from "module/util/chat";
import { executeStatusMacro } from "module/util/combatEventMacroExecution";
import { isFirstActiveGM } from "module/util/foundryUserUtils";
import { secondsPerTick } from "module/worldTime/time";
import type { VirtualToken } from "./VirtualToken";
import { statusEventSchedule } from "./statusEventSchedule";

export function eventEffect(item: Item): SplittermondActiveEffect | undefined {
    const effect = item.effects?.find((entry) => {
        const mode = entry.getFlag("splittermond", "worldTimeEvents");
        return mode === true || mode === "expiry";
    });
    return effect instanceof SplittermondActiveEffect ? effect : undefined;
}

function statusToken(item: Item, startTick: number, interval: number, times: number): VirtualToken {
    const system = item.system as StatusEffectDataModel;
    return {
        name: item.name,
        img: item.img,
        statusId: item.id,
        description: system.description ?? "",
        level: system.level,
        startTick,
        interval,
        times,
        macroRef: system.combatEvent?.macroRef ?? null,
        postDescription: system.combatEvent?.postDescription ?? true,
    };
}

function timer(item: Item, effect: SplittermondActiveEffect, previous: number, now: number) {
    if (!effect.transfer || effect.durationMode !== "timed" || effect.disabled || effect.isSuppressedByItem) return;
    const start = effect.worldTimeStart;
    const { seconds, expired } = effect.duration;
    // A large step can cross every trigger and the expiry boundary at once.
    if (start === undefined || !seconds || (effect.isSuppressed && !expired)) return;
    const expiryOnly = effect.getFlag("splittermond", "worldTimeEvents") === "expiry";
    const { interval, repeats } = expiryOnly
        ? { interval: seconds / secondsPerTick(), repeats: 1 }
        : (item.system as StatusEffectDataModel).combatEvent;
    const schedule = statusEventSchedule({ start, seconds, interval, repeats }, previous, now);
    return schedule ? { ...schedule, start, expiryOnly } : undefined;
}

function lastActivation(effect: SplittermondActiveEffect, start: number): number {
    const saved = effect.getFlag("splittermond", "lastStatusEvent");
    if (!saved || typeof saved !== "object" || !("start" in saved) || saved.start !== start) return 0;
    return "number" in saved && typeof saved.number === "number" ? saved.number : 0;
}

export function statusTokenForBar(item: Item, currentTick: number): VirtualToken | null {
    if (item.type !== "statuseffect") return null;
    const system = item.system as StatusEffectDataModel & { startTick?: number; interval?: number; times?: number };
    if (system.level === 0) return null;
    const effect = eventEffect(item);
    if (!effect) {
        const start = system.combatEvent?.startTick ?? system.startTick;
        const interval = system.combatEvent?.interval ?? system.interval;
        if (!start || start <= 0 || !interval || interval <= 0) return null;
        return statusToken(item, start, interval, system.combatEvent?.repeats ?? system.times ?? 90);
    }
    const now = foundryApi.time.worldTime;
    const schedule = timer(item, effect, now, now);
    if (!schedule) return null;
    const { start, period, interval, times, last, expiryOnly } = schedule;
    // Rewinding restores the expiry marker. Only the chat delivery stays deduplicated.
    const marksEnd = times === 1 && period === effect.duration.seconds;
    const completed = marksEnd ? last : Math.max(last, lastActivation(effect, start));
    if (completed >= times) return null;
    const firstTick = currentTick + Math.ceil((start + period - now) / secondsPerTick());
    return { ...statusToken(item, firstTick, interval, times), worldTime: true, expiryOnly, completed };
}

export interface PendingEvent {
    effect: SplittermondActiveEffect;
    item: Item;
    start: number;
    time: number;
    number: number;
    token: VirtualToken;
}

export function collectStatusEvents(
    events: PendingEvent[],
    effect: SplittermondActiveEffect,
    previous: number,
    now: number
) {
    const item = effect.item;
    if (now <= previous || item?.type !== "statuseffect" || eventEffect(item) !== effect) return;
    const schedule = timer(item, effect, previous, now);
    if (!schedule) return;
    const { start, interval, period, times, first, last } = schedule;
    if (first > last) return;
    const token = { ...statusToken(item, interval, interval, times), worldTime: true, expiryOnly: schedule.expiryOnly };
    for (let number = first; number <= last; number++) {
        events.push({ effect, item, start, time: start + period * number, number, token });
    }
}

// Serialize overlapping clock updates. A rewind can restore a modifier, but cannot undo a chat card or macro.
let pending = Promise.resolve();
export function dispatchStatusEvents(events: PendingEvent[]) {
    if (!events.length || !isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
    for (const event of events.sort((a, b) => a.time - b.time)) {
        pending = pending
            .then(() => sendEvent(event))
            .catch((error: unknown) => {
                console.error("Splittermond | Failed to deliver status event", error);
            });
    }
}

async function sendEvent({ effect, item, start, number, token }: PendingEvent) {
    const actor = item.actor;
    if (!actor || actor.items.get(item.id) !== item || eventEffect(item) !== effect || effect.worldTimeStart !== start)
        return;
    if (effect.disabled || effect.isSuppressedByItem || lastActivation(effect, start) >= number) return;

    await effect.setFlag("splittermond", "lastStatusEvent", { start, number });
    if (token.postDescription) {
        const data = await prepareStatusEffectMessage(actor, {
            virtualToken: token,
            activationNo: number,
            maxActivation: token.times,
            onTick: token.interval * number,
        });
        await foundryApi.createChatMessage(data);
    }
    if (token.macroRef?.uuid) {
        const combatant = foundryApi.getCombatForActor(actor)?.combatants.find((entry) => entry.actor === actor);
        await executeStatusMacro(token, actor, combatant?.token);
    }
}
