import type SplittermondActor from "../actor";
import type SplittermondItem from "module/item/item";
import { copyCompendiumEffectToItem } from "module/activeEffect/compendiumEffectAssignment";
import { substituteSkill } from "module/activeEffect/sentinelSubstitution";
import { genesisCharacterImport, type ImportedItem, itemKey, modifierUuid } from "./characterImport";
import type { GenesisCharacter } from "./types";

export const importDialog = {
    titleKey: "Import",
    contentKey: "splittermond.updateOrOverwriteActor",
    yesKey: "splittermond.update",
    noKey: "splittermond.overwrite",
};

export async function importGenesis(
    actor: SplittermondActor,
    data: GenesisCharacter,
    updateActor: boolean,
    importDocument: (json: string) => Promise<SplittermondActor>
) {
    const { system, items, assignments } = genesisCharacterImport(actor, data);
    // Updates may fill empty notes, but only an explicit overwrite may replace existing notes.
    if (!("notes" in actor.system) || (updateActor && actor.system.notes)) {
        delete system.notes;
    } else if (!updateActor) {
        system.notes ??= actor.system.notes;
    }

    if (updateActor) {
        // Writing a snapshot of the entire actor here would restore stale items and currency.
        await actor.update({ name: data.name, system });
        const created = await updateItems(actor, items);
        await applyEffects(created, assignments, true);
        return actor;
    }

    const source: { prototypeToken: object } = actor.toObject();
    const imported = await importDocument(
        JSON.stringify({
            ...source,
            name: data.name,
            prototypeToken: { ...source.prototypeToken, name: data.name, actorLink: true },
            system: { ...system, currency: currency(data.telare) },
            items,
        })
    );
    await applyEffects(imported.items.contents, assignments, false);
    return imported;
}

function currency(telare = 0) {
    const S = Math.floor(telare / 10000);
    const L = Math.floor(telare / 100) - S * 100;
    return { S, L, T: Math.floor(telare) - L * 100 - S * 10000 };
}

async function updateItems(actor: SplittermondActor, items: ImportedItem[]) {
    const updates: ImportedItem[] = [];
    const additions: ImportedItem[] = [];
    for (const item of items) {
        const key = itemKey(item);
        const existing = item._id
            ? actor.items.get(item._id)
            : actor.items.find((candidate) => itemKey(candidate) === key);
        if (existing) {
            const { img, ...changes } = item;
            updates.push({ ...changes, _id: existing.id });
        } else {
            additions.push(item);
        }
    }
    if (updates.length) await actor.updateEmbeddedDocuments("Item", updates);
    if (!additions.length) return [];
    const created = await actor.createEmbeddedDocuments("Item", additions);
    return created.map((item) => actor.items.get(item.id)).filter((item) => item !== undefined);
}

async function applyEffects(
    items: readonly SplittermondItem[],
    assignments: ReturnType<typeof genesisCharacterImport>["assignments"],
    createdAsEmbedded: boolean
) {
    for (const item of items) {
        const assignment = assignments.get(itemKey(item));
        if (!assignment) continue;
        // Item._onCreate handles matching names when creating embedded documents directly.
        if (createdAsEmbedded && modifierUuid(item.name.toLowerCase()) === assignment.uuid) continue;
        if (item.effects.some((effect) => effect.getFlag("core", "sourceId") === assignment.uuid)) continue;
        await copyCompendiumEffectToItem(item, assignment.uuid, substituteSkill(assignment.skill));
    }
}
