import { foundryApi } from "module/api/foundryApi";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import type SplittermondItem from "module/item/item";
import type { EffectDataObject, EffectSubstitutor, SplittermondEffectFlags } from "./types";
import { modifiers } from "module/config/modifiers";
import { fields } from "module/data/SplittermondDataModel";
import { registerHook } from "module/hooks/registration";

const assignments: Readonly<Record<string, string>> = modifiers;
const assignedEffects = new Set(Object.values(assignments));

export function compendiumAssignment(item: SplittermondItem) {
    if (item.type !== "strength" && item.type !== "mastery") return;
    const target = assignments[item.name.toLowerCase()];
    const stale = item.effects.filter((effect) => {
        const source = effect.getFlag("core", "sourceId");
        return typeof source === "string" && source !== target && assignedEffects.has(source);
    });
    const missing = target && !item.effects.some((effect) => effect.getFlag("core", "sourceId") === target);
    return stale.length || missing ? { stale, target: missing ? target : undefined } : undefined;
}

const ready = registerHook("splittermond.itemEffectsReady", () => [
    new fields.StringField({ required: true, nullable: false }),
]);

// Only the initiating client awaits both operations. A veto can leave no final document hook.
export function notifyItemEffectsReady(item: SplittermondItem) {
    if (!item.actor) return;
    ready.call(item.uuid);
    if (foundryApi.users.some((user) => user.active && user.id !== foundryApi.currentUser.id)) {
        foundryApi.socket.emit("system.splittermond", { type: "itemEffectsReady", itemUuid: item.uuid });
    }
}

export function onItemEffectsReady(listener: (uuid: string) => void) {
    ready.subscribe(listener);
    foundryApi.socket.on("system.splittermond", (data) => {
        if (
            data &&
            typeof data === "object" &&
            "type" in data &&
            data.type === "itemEffectsReady" &&
            "itemUuid" in data &&
            typeof data.itemUuid === "string"
        )
            listener(data.itemUuid);
    });
}

export async function copyCompendiumEffectToItem(
    item: SplittermondItem,
    uuid: string,
    substitutor: EffectSubstitutor = (e) => e
): Promise<FoundryDocument[]> {
    const resolved = await foundryApi.utils.fromUUID(uuid);
    if (!resolved) return [];
    const compendiumEffect = resolved as FoundryActiveEffect;

    const data = compendiumEffect.toObject() as EffectDataObject;
    delete data._id;

    data.flags = foundryApi.utils.mergeObject(data.flags ?? {}, {
        core: { sourceId: compendiumEffect.uuid },
    }) as SplittermondEffectFlags;
    data.origin = item.uuid;
    data.transfer = true;
    if (data.type !== "modifier") data.type = "modifier";

    const substitutedData = substitutor(data);

    return item.createEmbeddedDocuments("ActiveEffect", [substitutedData]);
}
