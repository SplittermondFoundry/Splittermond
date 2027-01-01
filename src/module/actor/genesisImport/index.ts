import type SplittermondActor from "../actor";
import type SplittermondItem from "module/item/item";
import { copyCompendiumEffectToItem } from "module/activeEffect/compendiumEffectAssignment";
import { substituteSkill } from "module/activeEffect/sentinelSubstitution";
import type { EffectDataObject } from "module/activeEffect";
import {
    genesisCharacterImport,
    type ImportedItem,
    itemKey,
    modifierUuid,
    prepareTraits,
    specializeModifier,
} from "./characterImport";
import type { GenesisCharacter } from "./types";
import { FoundryDialog } from "module/api/Application";
import { foundryApi } from "module/api/foundryApi";
import { itemLibrary } from "./itemLibrary";
import { matchSpells, prepareSpells } from "./spellUpdates";

async function chooseImportMode(atRisk: boolean) {
    return FoundryDialog.prompt({
        window: { title: "Import" },
        content: foundryApi.localize(
            atRisk ? "splittermond.genesisImport.overwriteWarning" : "splittermond.updateOrOverwriteActor"
        ),
        rejectClose: false,
        ok: { action: "update", label: "splittermond.update", default: true },
        buttons: [
            {
                action: "overwrite",
                label: atRisk ? "splittermond.genesisImport.overwriteAnyway" : "splittermond.overwrite",
            },
            { action: "cancel", label: "splittermond.cancel" },
        ],
    });
}

export async function importGenesis(
    actor: SplittermondActor,
    data: GenesisCharacter,
    updateActor: boolean | undefined,
    importDocument: (json: string) => Promise<SplittermondActor>
) {
    const { matches, unmatched } = matchSpells(actor.spells, data.spells);
    const atRisk =
        unmatched.size > 0 ||
        matches.some(({ current, incomplete, spell }) => {
            if (!current) return false;
            const incoming = spell.flags.splittermond.genesisSpell;
            return (
                incomplete ||
                current.genesisSpell?.additional ||
                (incoming.missingOptions && Object.values(current.degreeOfSuccessOptions).some(Boolean))
            );
        });
    if (updateActor === undefined || (!updateActor && atRisk)) {
        const mode = await chooseImportMode(atRisk);
        if (mode !== "update" && mode !== "overwrite") return actor;
        updateActor = mode === "update";
    }
    const selected = updateActor ? matches.filter((match) => !match.ambiguous) : matches;
    const { system, items, traits, ambiguousTraits } = genesisCharacterImport(actor, data, updateActor);
    if (updateActor) {
        // Keep a known ID for both template selection and subsequent imports.
        for (const { spell, current } of selected) {
            const origin = spell.flags.splittermond.genesisSpell;
            const savedId = current?.genesisSpell?.id;
            if (savedId && !origin.id?.trim()) origin.id = savedId;
        }
    }
    const library = await itemLibrary([...selected.map(({ spell }) => spell), ...traits]);
    const assignments = prepareTraits(traits, library);
    const preparedSpells = prepareSpells(selected, updateActor, library);
    function report(result: SplittermondActor) {
        if (ambiguousTraits.size) {
            foundryApi.warnUser("splittermond.genesisImport.ambiguousTraits", {
                names: [...ambiguousTraits].join(", "),
            });
        }
        if (selected.length !== matches.length) {
            const names = new Set(matches.filter((match) => match.ambiguous).map(({ spell }) => spell.name));
            foundryApi.warnUser("splittermond.genesisImport.ambiguousSpells", { names: [...names].join(", ") });
        }
        const imported = result.spells.filter((spell) => !updateActor || !unmatched.has(spell.id));
        const incomplete = imported.filter((spell) => spell.incomplete).length;
        const linked = imported.filter((spell) => spell.genesisSpell?.additional).length;
        if (incomplete) {
            foundryApi.warnUser("splittermond.genesisImport.summary", {
                total: String(imported.length),
                incomplete: String(incomplete),
            });
        }
        if (linked) foundryApi.warnUser("splittermond.genesisImport.retainedSchools", { linked: String(linked) });
        return result;
    }

    // Updates may fill empty notes, but only an explicit overwrite may replace existing notes.
    if (!("notes" in actor.system) || (updateActor && actor.system.notes)) {
        delete system.notes;
    } else if (!updateActor) {
        system.notes ??= actor.system.notes;
    }

    if (updateActor) {
        // Writing a snapshot of the entire actor here would restore stale items and currency.
        await actor.update({ name: data.name, system });
        const created = await updateItems(actor, [...items, ...preparedSpells]);
        const saved = traits.flatMap((trait) => (trait.saved && assignments.has(trait.saved.id) ? [trait.saved] : []));
        await applyEffects([...created, ...saved], assignments, true);
        return report(actor);
    }

    const source: { prototypeToken: object } = actor.toObject();
    const imported = await importDocument(
        JSON.stringify({
            ...source,
            name: data.name,
            prototypeToken: { ...source.prototypeToken, name: data.name, actorLink: true },
            system: { ...system, currency: currency(data.telare) },
            items: [...items, ...preparedSpells],
        })
    );
    await applyEffects(imported.items.contents, assignments, false);
    return report(imported);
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
            : item.type === "spell" || item.type === "strength" || item.type === "mastery"
              ? undefined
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

function specializeEffect(data: EffectDataObject, base: string, name: string) {
    let changed = false;
    for (const { attributes, selectable } of data.system?.modifiers ?? []) {
        const label = attributes.emphasis;
        if (!selectable || typeof label !== "string" || label.toLowerCase() !== base.toLowerCase()) continue;
        attributes.emphasis = name;
        if (attributes.name === label) attributes.name = name;
        changed = true;
    }
    const flags = data.flags?.splittermond;
    if (changed && flags?.rawInput) {
        const input = flags.rawInput;
        flags.rawInput = specializeModifier(input, base, name);
        if (data.name === input) data.name = flags.rawInput;
    }
}

async function applyEffects(
    items: readonly SplittermondItem[],
    assignments: ReturnType<typeof prepareTraits>,
    createdAsEmbedded: boolean
) {
    for (const item of items) {
        const assignment = assignments.get(item.id) ?? assignments.get(itemKey(item));
        if (!assignment) continue;
        if ("effects" in assignment) {
            const effects = assignment.effects.map((effect) => {
                const data: EffectDataObject = effect.toObject();
                if (assignment.base) specializeEffect(data, assignment.base, item.name);
                const { name, img, system, flags } = data;
                return {
                    name,
                    img,
                    system,
                    type: "modifier",
                    transfer: true,
                    origin: item.uuid,
                    flags: { splittermond: { rawInput: flags?.splittermond?.rawInput } },
                };
            });
            const created = await item.createEmbeddedDocuments("ActiveEffect", effects);
            if (created.length) await item.setGenesisTrait({ effects: true });
            continue;
        }
        // Item._onCreate handles matching names when creating embedded documents directly.
        if (createdAsEmbedded && modifierUuid(item.name.toLowerCase()) === assignment.uuid) continue;
        if (item.effects.some((effect) => effect.getFlag("core", "sourceId") === assignment.uuid)) continue;
        await copyCompendiumEffectToItem(item, assignment.uuid, substituteSkill(assignment.skill));
    }
}
