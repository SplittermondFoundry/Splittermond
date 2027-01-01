import type SplittermondActor from "../actor";
import { foundryApi } from "module/api/foundryApi";
import { splittermond } from "module/config";
import type { SplittermondAttribute } from "module/config/attributes";
import type { ItemType } from "module/config/itemTypes";
import type { SplittermondSkill } from "module/config/skillGroups";
import type { DataModelConstructorInput, DeepPartial } from "module/api/DataModel";
import type { SplittermondItemDataModelType } from "module/item";
import { isMember } from "module/util/util";
import { existingTrait, hasDescription } from "./itemLibrary";
import { genesisBiographyImport } from "./biographyImport";
import { genesisEquipmentImport } from "./equipmentImport";
import type { GenesisCharacter, GenesisMastery } from "./types";

export interface ImportedItem {
    type: ItemType;
    name: string;
    _id?: string;
    img?: string;
    system?: DeepPartial<DataModelConstructorInput<SplittermondItemDataModelType>>;
}

export type ImportedTrait = { name: string } & (
    | { type: "strength"; system: { description?: string; quantity: number } }
    | { type: "mastery"; system: { description?: string; skill: SplittermondSkill; level: number; modifier?: string } }
);
export type DescriptionRequest = ImportedTrait & { keys: string[] };

interface EffectAssignment {
    uuid: string;
    skill?: SplittermondSkill;
}

export function itemKey(item: Pick<ImportedItem, "name" | "type" | "system">) {
    const key = `${item.name.trim().toLowerCase()}|${item.type}`;
    return item.type === "mastery" && item.system && "skill" in item.system ? `${key}|${item.system.skill}` : key;
}

export function modifierUuid(key: string) {
    const modifiers: Readonly<Record<string, string>> = splittermond.modifier;
    return Object.prototype.hasOwnProperty.call(modifiers, key) ? modifiers[key] : undefined;
}

function moonSign(data: GenesisCharacter["moonSign"], id?: string): ImportedItem {
    const description = data.description.replace(/Grad [1234]:/g, "<strong>$&</strong>");
    return {
        type: "moonsign",
        name: data.name,
        _id: id,
        img: `systems/splittermond/images/moonsign/${data.name.split(" ").join("_").toLowerCase()}.png`,
        system: { description: `<p>${description.split("\n").join("</p><p>")}</p>` },
    };
}

function mastery(
    data: GenesisMastery,
    skill: SplittermondSkill,
    assignments: Map<string, EffectAssignment>
): ImportedTrait {
    const system = { skill, level: data.level, description: data.longDescription };
    const item = { type: "mastery" as const, name: data.name, system };
    const uuid = modifierUuid(data.id);
    if (uuid) {
        assignments.set(itemKey(item), { uuid, skill });
    } else if (data.specialization) {
        system.description = foundryApi.localize("splittermond.emphasis");
        const emphasis = /(.*) [1-9]/.exec(data.name);
        if (emphasis) {
            return { ...item, system: { ...system, modifier: `${skill} emphasis="${emphasis[1]}" +${data.level}` } };
        }
    }
    return item;
}

function characterAttributes(attributes: Record<SplittermondAttribute, object>, data: GenesisCharacter) {
    const species: { value: string; size?: number } = { value: data.race };
    for (const entry of data.attributes) {
        const key = entry.id.toLowerCase();
        if (key === "size") species.size = entry.value;
        if (isMember(splittermond.attributes, key)) {
            attributes[key] = { species: 0, initial: entry.startValue, advances: entry.value - entry.startValue };
        }
    }
    return { attributes, species };
}

export function genesisCharacterImport(actor: SplittermondActor, data: GenesisCharacter, update: boolean) {
    const assignments = new Map<string, EffectAssignment>();
    const items: ImportedItem[] = [moonSign(data.moonSign, actor.items.find((item) => item.type === "moonsign")?.id)];
    const missingDescriptions: DescriptionRequest[] = [];
    const ambiguousTraits = new Set<string>();
    const existing = update ? actor.items.contents : [];

    function addTrait(item: ImportedTrait, ...keys: string[]) {
        const saved = existingTrait(existing, item);
        if (saved === null) {
            ambiguousTraits.add(item.name);
            return;
        }
        items.push(saved ? { ...item, _id: saved.id, name: saved.name } : item);
        if (hasDescription(item.system.description, ...keys)) return;
        if (saved && "description" in saved.system) {
            if (saved.system.description) delete item.system.description;
            if (hasDescription(saved.system.description, ...keys)) return;
        }
        // Share the pending item data without persisting lookup keys on the document.
        missingDescriptions.push({ ...item, keys });
    }

    for (const name of data.weaknesses) items.push({ type: "weakness", name });
    for (const name of data.languages) items.push({ type: "language", name });
    for (const name of data.cultureLores) items.push({ type: "culturelore", name });

    const { attributes, skills } = actor.system.toObject();
    for (const skill of data.skills) {
        const id = skill.id.toLowerCase();
        if (!isMember(splittermond.skillGroups.all, id)) {
            console.warn(`Splittermond | Unknown skill: ${id}`);
            continue;
        }
        skills[id].points = skill.points;
        for (const entry of skill.masterships) {
            addTrait(
                mastery(entry, id, assignments),
                `mastership.${id}.${entry.id}.desc`,
                `mastership.${entry.id}.desc`
            );
        }
    }

    for (const power of data.powers) {
        const item = {
            type: "strength" as const,
            name: power.name,
            system: { quantity: power.count, description: power.longDescription },
        };
        const uuid = modifierUuid(power.id);
        if (uuid) assignments.set(itemKey(item), { uuid });
        addTrait(item, `power.${power.id}.desc`);
    }
    for (const resource of data.resources) {
        items.push({
            type: "resource",
            name: resource.name,
            system: { value: resource.value, description: resource.description },
        });
    }
    items.push(...genesisEquipmentImport(data));

    const system = {
        ...genesisBiographyImport(data),
        ...characterAttributes(attributes, data),
        sex: data.gender,
        culture: data.culture,
        ancestry: data.background,
        education: data.education,
        experience: { free: data.freeExp, spent: data.investedExp },
        skills,
    };
    return { system, items, assignments, missingDescriptions, ambiguousTraits };
}
