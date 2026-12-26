import { SplittermondActiveEffect } from "module/activeEffect/SplittermondActiveEffect";
import SplittermondActor from "module/actor/actor";
import { foundryApi } from "module/api/foundryApi";
import type { FoundryCombatant } from "module/api/foundryTypes";
import type { StatusEffectDataModel } from "module/item/dataModel/StatusEffectDataModel";
import { prepareStatusEffectMessage } from "module/util/chat";
import { createConditionDamageCard } from "module/util/chat/damageChatMessage/conditionDamageCard";
import { executeStatusMacro } from "module/util/combatEventMacroExecution";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { secondsPerTick } from "module/worldTime/time";
import type { VirtualToken } from "./VirtualToken";
import { snapToInteger, statusEventSchedule } from "./statusEventSchedule";

// The first applicable effect sets the initial cadence, the last to end bounds it.
export function eventTiming(item: Item, added?: SplittermondActiveEffect) {
    let effect: SplittermondActiveEffect | undefined;
    let multiple = false;
    let start: number | undefined;
    let latest = -Infinity;
    for (const candidate of item.effects) {
        if (
            !(candidate instanceof SplittermondActiveEffect) ||
            !candidate.transfer ||
            candidate.durationMode !== "timed"
        )
            continue;
        // A disabled timer is different from a condition with no timer at all.
        if (effect) multiple = true;
        effect ??= candidate;
        if (!canTrigger(candidate)) continue;
        const from = candidate.worldTimeStart;
        // A newly transferred bonus can extend an existing sequence, but cannot move its first tick.
        if (candidate !== added && from !== undefined) start = Math.min(start ?? from, from);
        const end = (from ?? 0) + (candidate.duration.seconds ?? 0);
        if (end > latest || (end === latest && candidate.id < effect.id)) {
            effect = candidate;
            latest = end;
        }
    }
    return { effect, start: start ?? effect?.worldTimeStart, multiple };
}

interface Timer {
    source: Item | SplittermondActiveEffect;
    status?: Item;
    start: number;
    seconds: number;
    interval: number;
    repeats: number | null;
    expiryOnly: boolean;
}

type Schedule = NonNullable<ReturnType<typeof statusEventSchedule>>;

function canTrigger(effect: SplittermondActiveEffect): boolean {
    // A single clock update can cross both a trigger and the end of the effect.
    return (
        effect.durationMode === "timed" &&
        (!effect.item || effect.transfer) &&
        !effect.disabled &&
        !effect.isSuppressedByItem &&
        (!effect.isSuppressed || effect.duration.expired)
    );
}

function schedules(actor: Actor, previous: number, now: number) {
    const result: { timer: Timer; schedule: Schedule }[] = [];
    function add(timer: Timer) {
        const schedule = statusEventSchedule(timer, previous, now);
        if (schedule) result.push({ timer, schedule });
        return schedule;
    }

    const covered = new Set<SplittermondActiveEffect>();
    for (const item of actor.items) {
        if (item.type !== "statuseffect") continue;
        const { level, combatEvent } = item.system as StatusEffectDataModel;
        if (level === 0) continue;
        const { effect, start: firstStart } = eventTiming(item);
        if (effect && !canTrigger(effect)) continue;
        const start = combatEvent.worldTimeStart ?? firstStart;
        if (start === undefined) continue;
        const duration = effect?.duration.seconds;
        const effectStart = effect?.worldTimeStart;
        const seconds = duration && effectStart !== undefined ? duration + (effectStart - start) : Infinity;
        const { interval, repeats } = combatEvent;
        if (effect) covered.add(effect);
        if (interval && interval > 0) {
            const schedule = add({
                source: effect ?? item,
                status: item,
                start,
                seconds,
                interval,
                repeats,
                expiryOnly: false,
            });
            // Do not announce a condition twice when its final occurrence already marks the end.
            if (schedule?.endsAtExpiry) continue;
        }
        if (effect && duration && effectStart !== undefined) {
            add(expiryTimer(effect, effectStart, item));
        }
    }

    for (const effect of actor.allApplicableEffects()) {
        if (!(effect instanceof SplittermondActiveEffect) || covered.has(effect) || !canTrigger(effect)) continue;
        const start = effect.worldTimeStart;
        const seconds = effect.duration.seconds;
        if (start !== undefined && seconds && seconds > 0) add(expiryTimer(effect, start));
    }
    return result;
}

function expirySeconds(effect: SplittermondActiveEffect) {
    // A pure expiry is due on the first inactive tick. Configured combat events still fire on their target tick.
    const { seconds, units, expiry } = effect.duration;
    if (!seconds) return 0;
    return units === "rounds" && expiry === "roundEnd" ? seconds + secondsPerTick() : seconds;
}

function expiryTimer(effect: SplittermondActiveEffect, start: number, status?: Item): Timer {
    const seconds = expirySeconds(effect);
    return {
        source: effect,
        status,
        start,
        seconds,
        interval: seconds / secondsPerTick(),
        repeats: 1,
        expiryOnly: true,
    };
}

// A condition with an interval runs its macro and records its progress only on the interval.
// A separate expiry uses the chat receipt so a rewind cannot replay the last macro.
function isExpiryNotice(timer: Timer) {
    return !timer.status || (timer.expiryOnly && !!(timer.status.system as StatusEffectDataModel).combatEvent.interval);
}

function eventToken(timer: Timer, startTick: number, schedule: Schedule): VirtualToken {
    const { source, status, interval, expiryOnly } = timer;
    const system = status?.system as StatusEffectDataModel | undefined;
    return {
        name: status?.name ?? source.name,
        img: status?.img ?? source.img,
        statusId: status?.id,
        description: system?.description ?? "",
        level: system?.level,
        startTick,
        interval,
        times: schedule.times,
        hasSeparateExpiry: Number.isFinite(timer.seconds) && !schedule.endsAtExpiry,
        macroRef: isExpiryNotice(timer) ? undefined : system?.combatEvent.macroRef,
        postDescription: system?.combatEvent.postDescription ?? true,
        expiryOnly,
        customStart: system?.combatEvent.worldTimeStart != null && !!system.combatEvent.startTick,
    };
}

function lastActivation(timer: Timer): number {
    const saved =
        (timer.status !== timer.source ? timer.status?.getFlag("splittermond", "lastStatusEvent") : undefined) ??
        timer.source.getFlag("splittermond", "lastStatusEvent");
    if (!saved || typeof saved !== "object" || !("start" in saved) || saved.start !== timer.start) return 0;
    const savedEnd = "end" in saved ? saved.end : undefined;
    if (savedEnd !== (timer.expiryOnly ? timer.start + timer.seconds : undefined)) return 0;
    return "number" in saved && typeof saved.number === "number" ? saved.number : 0;
}

export function tokensForBar(actor: Actor, currentTick: number): VirtualToken[] {
    const now = foundryApi.time.worldTime;
    const tokens: VirtualToken[] = [];
    for (const { timer, schedule } of schedules(actor, now, now)) {
        const { times, last, endsAtExpiry } = schedule;
        // A rewind restores an expiry marker even when it coincided with the last occurrence.
        const delivered = timer.status ? lastActivation(timer) : 0;
        const completed = Math.max(last, endsAtExpiry ? Math.min(delivered, times - 1) : delivered);
        if (completed >= times) continue;
        const firstTick = currentTick + (timer.start - now) / secondsPerTick() + timer.interval;
        tokens.push({ ...eventToken(timer, firstTick, schedule), completed });
    }
    return tokens;
}

export interface PendingEvent {
    actor: Actor;
    timer: Timer;
    time: number;
    number: number;
    last: number;
    period: number;
    token: VirtualToken;
    publicTokenExpiry: boolean;
}

export function collectStatusEvents(events: PendingEvent[], actor: Actor, previous: number, now: number) {
    for (const { timer, schedule } of schedules(actor, previous, now)) {
        if (schedule.first > schedule.last) continue;
        const { interval, period, first, last } = schedule;
        const next = timer.status ? Math.max(first, lastActivation(timer) + 1) : first;
        if (next > last) continue;
        const token = eventToken(timer, interval, schedule);
        const publicTokenExpiry =
            isExpiryNotice(timer) && actor.isToken && isPublic(actor, foundryApi.getCombatantForActor(actor));
        // Keep only the next deadline for each timer, even after a jump of several days.
        events.push({
            actor,
            timer,
            time: timer.start + period * next,
            number: next,
            last,
            period,
            token,
            publicTokenExpiry,
        });
    }
}

function lastForDelivery(event: PendingEvent, pending: PendingEvent[]) {
    const { timer, number, last, token, period } = event;
    if (number === last || token.macroRef?.uuid || !timer.status) return number;
    const input = (timer.status.system as StatusEffectDataModel).damage.stringInput;
    // Silent intervals need only the final receipt to prevent replay after a rewind.
    const silent = !input && !token.postDescription;
    const groupDamage = timer.repeats === -1 && input && !/[wd]/i.test(input);
    if (!silent && !groupDamage) return number;

    // A macro can change any actor's next occurrence.
    const macro = pending.find((other) => other.token.macroRef?.uuid);
    if (!macro) return last;
    const beforeMacro = Math.floor(snapToInteger((macro.time - timer.start) / period));
    return Math.max(number, Math.min(last, beforeMacro));
}

function byTime(a: PendingEvent, b: PendingEvent) {
    // A visible token must claim a shared expiry before its unrepresented base actor does.
    return a.time - b.time || Number(b.publicTokenExpiry) - Number(a.publicTokenExpiry);
}

// An earlier macro can still be editing the documents when the next clock update arrives.
let pending = Promise.resolve();
export function dispatchStatusEvents(actors: Actor[], previous: number, now: number) {
    pending = pending
        .then(() => deliverEvents(actors, previous, now))
        .catch((error: unknown) => {
            console.error("Splittermond | Failed to plan status events", error);
        });
}

async function deliverEvents(actors: Actor[], previous: number, now: number) {
    let events: PendingEvent[] = [];
    for (const actor of actors) collectStatusEvents(events, actor, previous, now);
    while (events.length) {
        events.sort(byTime);
        const event = events.shift()!;
        const number = lastForDelivery(event, events);
        if (number < event.last) {
            events.push({ ...event, number: number + 1, time: event.timer.start + event.period * (number + 1) });
        }
        try {
            const changed = await sendEvent(event, number);
            if (!changed?.size || event.time >= now) continue;

            // Preserve simultaneous events. A different actor's first deadline may now fall within this jump.
            events = events.filter((e) => e.time <= event.time || !changed.has(e.actor));
            for (const actor of changed) {
                if (actors.includes(actor)) collectStatusEvents(events, actor, event.time, now);
            }
        } catch (error) {
            console.error("Splittermond | Failed to deliver status event", error);
        }
    }
}

async function sendEvent({ timer, number: first, token, time }: PendingEvent, number: number) {
    const { source, status, start } = timer;
    const actor = source.actor;
    if (!actor || (status && lastActivation(timer) >= number)) return;
    if (status && (actor.items.get(status.id) !== status || (status.system as StatusEffectDataModel).level === 0))
        return;
    if (source instanceof SplittermondActiveEffect) {
        const owner = source.item ?? actor;
        if (owner.effects.get(source.id) !== source || !canTrigger(source)) return;
        if (source.item && actor.items.get(source.item.id) !== source.item) return;
        if (timer.expiryOnly && expirySeconds(source) !== timer.seconds) return;
    }
    if (status && !timer.expiryOnly) {
        const { combatEvent } = status.system as StatusEffectDataModel;
        if ((combatEvent.worldTimeStart ?? eventTiming(status).start) !== start) return;
    } else if (source instanceof SplittermondActiveEffect && source.worldTimeStart !== start) return;
    const expiry = isExpiryNotice(timer) ? { effect: expiryIdentity(source), start, end: time } : undefined;
    if (status && !expiry) {
        const receipt = timer.expiryOnly ? { start, number, end: time } : { start, number };
        await status.setFlag("splittermond", "lastStatusEvent", receipt);
    } else if (expiry && hasExpiryMessage(expiry)) return;
    const combatant = foundryApi.getCombatantForActor(actor);
    const condition = status && !timer.expiryOnly ? (status.system as StatusEffectDataModel) : undefined;
    if (token.postDescription || condition?.damage.stringInput) {
        try {
            const whisper = eventRecipients(actor, combatant);
            const data =
                token.postDescription &&
                (await prepareStatusEffectMessage(actor, {
                    virtualToken: token,
                    activationNo: number,
                    maxActivation: token.times,
                    // Drop floating-point noise from the chat label only (e.g. 3 × 1.4 ticks).
                    onTick: Number((token.interval * number).toPrecision(15)),
                }));
            if (condition?.damage.stringInput && actor instanceof SplittermondActor) {
                const card = await createConditionDamageCard(actor, token.name, condition, whisper, number - first + 1);
                await card.sendToChat(data ? data.content : "");
            } else if (data) {
                await foundryApi.createChatMessage({
                    ...data,
                    whisper,
                    ...(expiry && { flags: { splittermond: { effectExpiry: expiry } } }),
                });
            }
        } catch (error) {
            console.error("Splittermond | Failed to post status message", error);
        }
    }
    if (!token.macroRef?.uuid) return;
    return trackMacroChanges(() => executeStatusMacro(token, actor, combatant?.token));
}

const eventHooks = [
    "createItem",
    "updateItem",
    "deleteItem",
    "createActiveEffect",
    "updateActiveEffect",
    "deleteActiveEffect",
];

async function trackMacroChanges(run: () => Promise<void>) {
    const changed = new Set<Actor>();
    const track = (document: Item | FoundryActiveEffect) => {
        if (document.actor) changed.add(document.actor);
    };
    const updateItem = (item: Item, changes: Record<string, unknown>) => {
        // A counter stored in an item flag does not affect the schedule or the chat card.
        if ("system" in changes || "effects" in changes || "name" in changes || "img" in changes) track(item);
    };
    const ids = eventHooks.map((name) => foundryApi.hooks.on(name, name === "updateItem" ? updateItem : track));
    try {
        await run();
        return changed;
    } finally {
        eventHooks.forEach((name, i) => foundryApi.hooks.off(name, ids[i]));
    }
}

function isPublic(actor: Actor, combatant: FoundryCombatant | null): boolean {
    // The GM advances time for actors across all scenes. Only publicly represented actors get public cards.
    return combatant
        ? !combatant.hidden && !combatant.token?.hidden && (!combatant.combat.scene || combatant.combat.scene.active)
        : foundryApi.scenes.some((scene) => scene.active && scene.tokens.some((t) => !t.hidden && t.actor === actor));
}

function eventRecipients(actor: Actor, combatant: FoundryCombatant | null): string[] {
    if (isPublic(actor, combatant)) return [];
    return foundryApi.users
        .filter((user) => user.isGM || actor.testUserPermission(user, "OWNER"))
        .map((user) => user.id);
}

function hasExpiryMessage(expiry: { effect: string; start: number; end: number }): boolean {
    return foundryApi.messages.some((message) => {
        const receipt = message.getFlag("splittermond", "effectExpiry");
        return (
            receipt &&
            typeof receipt === "object" &&
            "effect" in receipt &&
            "start" in receipt &&
            receipt.effect === expiry.effect &&
            receipt.start === expiry.start &&
            (!("end" in receipt) || receipt.end === expiry.end)
        );
    });
}

// A synthetic actor can inherit the same effect from its base actor. Token-only effects keep their own UUID.
function expiryIdentity(source: Item | SplittermondActiveEffect): string {
    if (!(source instanceof SplittermondActiveEffect) || !source.actor?.isToken) return source.uuid;
    const base = foundryApi.collections.actors.get(source.actor.id);
    const owner = source.item ? base?.items.get(source.item.id) : base;
    const inherited = owner?.effects.get(source.id);
    return inherited instanceof SplittermondActiveEffect &&
        inherited.worldTimeStart === source.worldTimeStart &&
        inherited.duration.seconds === source.duration.seconds
        ? inherited.uuid
        : source.uuid;
}
