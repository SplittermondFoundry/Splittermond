import SplittermondItem, { type GenesisTraitField, type GenesisTraitState } from "module/item/item";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { parseModifiers } from "module/modifiers/parsing";
import { normalizeKey } from "module/modifiers/parsing/normalizer";
import { MasteryDataModel, type MasteryDataModelType } from "module/item/dataModel/MasteryDataModel";
import { StrengthDataModel, type StrengthDataModelType } from "module/item/dataModel/StrengthDataModel";
import type SplittermondActor from "../actor";
import { foundryApi } from "module/api/foundryApi";
import { splittermond } from "module/config";
import type { SplittermondAttribute } from "module/config/attributes";
import type { ItemType } from "module/config/itemTypes";
import type { SplittermondSkill } from "module/config/skillGroups";
import type { DataModelConstructorInput, DeepPartial } from "module/api/DataModel";
import type { SplittermondItemDataModelType } from "module/item";
import { isMember } from "module/util/util";
import { existingTrait, hasDescription, generalMasteryName, type ItemLibrary, traitSystem } from "./itemLibrary";
import { genesisBiographyImport } from "./biographyImport";
import { genesisEquipmentImport } from "./equipmentImport";
import type { GenesisCharacter, GenesisMastery, GenesisTrait } from "./types";

export interface ImportedItem {
    type: ItemType;
    name: string;
    _id?: string;
    img?: string;
    system?: DeepPartial<DataModelConstructorInput<SplittermondItemDataModelType>>;
}

export type ImportedTrait = { name: string } & (
    | { type: "strength"; system: Partial<StrengthDataModelType> & { quantity: number } }
    | { type: "mastery"; system: Partial<MasteryDataModelType> & { skill: SplittermondSkill; level: number } }
);

export type TraitRequest = ImportedTrait & {
    keys: string[];
    data: GenesisTrait;
    saved?: SplittermondItem;
    supplied: GenesisTraitState;
};

type EffectAssignment = { uuid: string; skill?: SplittermondSkill } | { effects: FoundryActiveEffect[]; base?: string };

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

function mastery(data: GenesisMastery, skill: SplittermondSkill): ImportedTrait {
    const system = { skill, level: data.level, description: data.longDescription };
    const item = { type: "mastery" as const, name: data.name, system };
    if (data.specialization && !modifierUuid(data.id)) {
        const emphasis = /(.*) [1-9]/.exec(data.name);
        if (emphasis) {
            return { ...item, system: { ...system, modifier: `${skill} emphasis="${emphasis[1]}" +${data.level}` } };
        }
    }
    return item;
}

// Use the same emphasis in the legacy modifier and the editable input of a copied effect.
export function specializeModifier(input: string, base: string, name: string) {
    const quote = name.includes('"') ? "'" : '"';
    if (name.includes(quote) || /=|\$\{/.test(name)) return input;
    const { modifiers, errors } = parseModifiers(input);
    if (errors.length) return input;
    const emphasis = `emphasis=${quote}${name}${quote}`;
    return modifiers
        .map(({ attributes, path, rawFragment }) => {
            const label = attributes.emphasis;
            if (typeof label !== "string" || label.toLowerCase() !== base.toLowerCase()) return rawFragment;
            if (rawFragment.startsWith(`${path}/`)) return rawFragment.replace(/^\S+/, () => `${path} ${emphasis}`);
            return rawFragment.replace(/(?<=\s)([^\s=]+)=(?:"[^"]*"|'[^']*'|\S+)/g, (token, key: string) =>
                normalizeKey(key) === "emphasis" ? emphasis : token
            );
        })
        .join(", ");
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
    const items: ImportedItem[] = [moonSign(data.moonSign, actor.items.find((item) => item.type === "moonsign")?.id)];
    const traits: TraitRequest[] = [];
    const ambiguousTraits = new Set<string>();
    const existing = update ? actor.items.contents : [];

    function addTrait(item: ImportedTrait, data: GenesisTrait, ...keys: string[]) {
        const saved = existingTrait(existing, item);
        if (saved === null) {
            ambiguousTraits.add(item.name);
            return;
        }
        const supplied: GenesisTraitState = {};
        const pending = { ...item, flags: SplittermondItem.genesisTraitFlags(supplied) };
        items.push(saved ? { ...pending, _id: saved.id, name: saved.name } : pending);
        traits.push({ ...item, keys, data, saved, supplied });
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
            addTrait(mastery(entry, id), entry, `mastership.${id}.${entry.id}.desc`, `mastership.${entry.id}.desc`);
        }
    }

    for (const power of data.powers) {
        const item = {
            type: "strength" as const,
            name: power.name,
            system: { quantity: power.count, description: power.longDescription },
        };
        addTrait(item, power, `power.${power.id}.desc`);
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
    return { system, items, traits, ambiguousTraits };
}

function fillTraitDetails(trait: TraitRequest, templates: SplittermondItem[], applied: Readonly<GenesisTraitState>) {
    const { system, keys, data } = trait;
    const previous = traitSystem(trait.saved);
    const details = templates.map(traitSystem).filter((entry) => entry !== undefined);
    const short = data.shortDescription?.trim();
    const emphasis = system.modifier ? foundryApi.localize("splittermond.emphasis") : undefined;
    const hasText = (text?: string | null) => hasDescription(text, ...keys);
    const fullText = (text?: string | null) => hasText(text) && text !== short && text !== emphasis;
    const templateText = details.find((entry) => fullText(entry.description))?.description;
    const description = hasText(system.description) ? system.description : templateText;
    const savedText = previous?.description;
    // A later export can omit the short text. Only replace the fallback we actually wrote.
    const fallback = applied.fallback;
    const edited = fallback ? savedText !== fallback : fullText(savedText) && savedText !== templateText;
    if (edited) {
        delete system.description;
    } else if (description) {
        system.description = description;
        if (fallback) trait.supplied.fallback = null;
    } else {
        const replacement = hasText(short) ? short : emphasis;
        if (replacement) {
            system.description = replacement;
            trait.supplied.fallback = replacement;
        } else if (savedText) delete system.description;
    }
    // A user can deliberately restore the schema default. Fill each property only once.
    const supplied = (key: GenesisTraitField) => key in trait.supplied || key in applied;
    const page = data.page?.trim() || details.find((entry) => entry.source?.trim())?.source;
    if (!previous?.source && page && !supplied("source")) {
        system.source = page;
        trait.supplied.source = true;
    }

    function isDefault(key: string, value: unknown) {
        return !value || (key === "level" && value === 1);
    }
    function fill<T extends object, K extends keyof T & GenesisTraitField>(
        target: Partial<T>,
        saved: T | undefined,
        template: T,
        fields: K[]
    ) {
        for (const key of fields) {
            if (supplied(key) || !isDefault(key, saved?.[key]) || isDefault(key, template[key])) continue;
            target[key] = template[key];
            trait.supplied[key] = true;
        }
    }
    for (const entry of details) {
        if (entry instanceof StrengthDataModel && trait.type === "strength") {
            fill(trait.system, previous instanceof StrengthDataModel ? previous : undefined, entry, [
                "level",
                "multiSelectable",
                "onCreationOnly",
                "origin",
            ]);
        }
        if (entry instanceof MasteryDataModel && trait.type === "mastery") {
            fill(trait.system, previous instanceof MasteryDataModel ? previous : undefined, entry, [
                "isGrandmaster",
                "isManeuver",
                "availableIn",
            ]);
        }
    }
}

// The pending trait shares its system data with the item written by the importer.
export function prepareTraits(traits: TraitRequest[], library: ItemLibrary) {
    const assignments = new Map<string, EffectAssignment>();
    for (const trait of traits) {
        const { saved, system, data } = trait;
        const templates: SplittermondItem[] = [];
        for (const group of library.get(trait) ?? []) {
            if (group.length !== 1) break;
            templates.push(group[0]);
        }
        const applied = saved?.genesisTrait ?? {};
        fillTraitDetails(trait, templates, applied);
        if (applied.effects || applied.modifier || saved?.effects.size || traitSystem(saved)?.modifier?.trim()) {
            delete system.modifier;
            continue;
        }
        const uuid = modifierUuid(data.id) ?? modifierUuid(trait.name.toLowerCase());
        const skill = trait.type === "mastery" ? trait.system.skill : undefined;
        if (uuid) {
            if (!saved) assignments.set(itemKey(trait), { uuid, skill });
            continue;
        }
        // Keep modifiers and transferable effects together and bound to their own skill.
        for (const template of templates) {
            if (system.modifier) break;
            const details = traitSystem(template);
            if (!details || (details instanceof MasteryDataModel && details.skill && details.skill !== skill)) continue;
            const effects = template.effects.filter(
                (effect) => effect.type === "modifier" && effect.transfer && !effect.disabled
            );
            const base = trait.type === "mastery" ? generalMasteryName(trait.name, template) : undefined;
            if (details.modifier?.trim()) {
                system.modifier = base ? specializeModifier(details.modifier, base, trait.name) : details.modifier;
            }
            if (effects.length) {
                assignments.set(saved?.id ?? itemKey(trait), { effects, base });
                break;
            }
        }
        if (system.modifier) trait.supplied.modifier = true;
    }
    return assignments;
}
