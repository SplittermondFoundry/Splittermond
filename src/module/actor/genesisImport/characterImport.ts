import type SplittermondActor from "../actor";
import { foundryApi } from "module/api/foundryApi";
import { splittermond } from "module/config";
import type { SplittermondAttribute } from "module/config/attributes";
import type { ItemType } from "module/config/itemTypes";
import type { SplittermondSkill } from "module/config/skillGroups";
import type { DataModelConstructorInput, DeepPartial } from "module/api/DataModel";
import type { SplittermondItemDataModelType } from "module/item";
import { isMember } from "module/util/util";
import { genesisBiographyImport } from "./biographyImport";
import { genesisEquipmentImport } from "./equipmentImport";
import { genesisSpellImport } from "./spellImport";
import type { GenesisCharacter, GenesisMastery } from "./types";

export interface ImportedItem {
    type: ItemType;
    name: string;
    _id?: string;
    img?: string;
    system?: DeepPartial<DataModelConstructorInput<SplittermondItemDataModelType>>;
}

interface EffectAssignment {
    uuid: string;
    skill?: SplittermondSkill;
}

export function itemKey(item: { name: string; type: ItemType }) {
    return `${item.name.trim().toLowerCase()}|${item.type}`;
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
): ImportedItem {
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

export function genesisCharacterImport(actor: SplittermondActor, data: GenesisCharacter) {
    const assignments = new Map<string, EffectAssignment>();
    const items: ImportedItem[] = [moonSign(data.moonSign, actor.items.find((item) => item.type === "moonsign")?.id)];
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
        for (const entry of skill.masterships) items.push(mastery(entry, id, assignments));
    }

    for (const power of data.powers) {
        const item = {
            type: "strength" as const,
            name: power.name,
            system: { quantity: power.count, description: power.longDescription },
        };
        const uuid = modifierUuid(power.id);
        if (uuid) assignments.set(itemKey(item), { uuid });
        items.push(item);
    }
    for (const resource of data.resources) {
        items.push({
            type: "resource",
            name: resource.name,
            system: { value: resource.value, description: resource.description },
        });
    }
    const spells = data.spells.map(genesisSpellImport);
    if (spells.includes(null)) foundryApi.warnUser("splittermond.genesisImport.spellValidation.spellsExcluded");
    items.push(...spells.filter((spell) => spell !== null), ...genesisEquipmentImport(data));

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
    return { system, items, assignments };
}
