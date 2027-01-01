import SplittermondSpellItem from "module/item/spell";
import {
    type GenesisSpellOrigin,
    genesisSpellFlags,
    spellIssues,
    validSpellCosts,
    validSpellDifficulty,
    validSpellGrade,
} from "module/item/genesisSpell";
import { type GenesisSpell, genesisSpellImport } from "./spellImport";
import type { DataModelConstructorInput, DeepPartial } from "module/api/DataModel";
import type { SpellDataModelType } from "module/item/dataModel/SpellDataModel";
import { hasDescription, type ItemLibrary } from "./itemLibrary";
import { toRollFormula } from "module/util/damage/util";
import type { ImportedItem } from "./characterImport";

export function matchSpells(existing: SplittermondSpellItem[], entries: GenesisSpell[]) {
    const unmatched = new Set(existing.map((item) => item.id));
    const spells = entries.map(genesisSpellImport).filter((spell) => spell !== null);
    const matches = spells.map((spell) => {
        const origin = spell.flags.splittermond.genesisSpell;
        const candidates = existing.filter((item) => {
            const previous = item.genesisSpell;
            // A manually corrected grade must not change the identity of an imported relic.
            if (previous) return previous.school === origin.school && previous.grade === origin.grade;
            return (
                item.system.skill === spell.system.skill &&
                (spell.system.skill !== "arcanelore" || item.system.skillLevel === spell.system.skillLevel)
            );
        });
        const exact = candidates.filter((item) => origin.id && item.genesisSpell?.id === origin.id);
        const found = exact.length
            ? exact
            : candidates.filter(
                  (item) =>
                      (!item.genesisSpell?.id || !origin.id?.trim()) &&
                      item.name.trim().toLowerCase() === spell.name.trim().toLowerCase()
              );
        const current = found.length === 1 ? found[0] : undefined;
        return {
            spell,
            current,
            ambiguous: found.length > 1,
            incomplete: spellIssues(spell.system, origin).length > 0,
        };
    });
    for (const match of matches) {
        if (!match.current) continue;
        match.ambiguous = matches.some((other) => other !== match && other.current === match.current);
        if (!match.ambiguous) unmatched.delete(match.current.id);
    }
    return { matches, unmatched };
}

type SpellMatch = ReturnType<typeof matchSpells>["matches"][number];

const textFields = ["source", "range", "effectDuration", "enhancementCosts", "enhancementDescription"] as const;

export function prepareSpells(matches: SpellMatch[], update: boolean, library: ItemLibrary): ImportedItem[] {
    return matches.map((match) => {
        const { spell } = match;
        const origin = { ...spell.flags.splittermond.genesisSpell };
        const current = update ? match.current : undefined;
        const previous = current?.genesisSpell;
        const descriptionKey = `spell.${origin.id}.descr`;
        const system: SpellChanges = { ...spell.system };
        // Older preview builds stored a second school on the regular spell.
        const additional = previous?.additional;
        const separate =
            additional &&
            matches.some(({ spell }) => {
                const other = spell.flags.splittermond.genesisSpell;
                return other.id === origin.id && other.school === additional.school && other.grade === additional.grade;
            });
        if (additional && !separate) origin.additional = { ...additional, retained: true };
        if (current) {
            preserveExisting(system, current.system, descriptionKey, match.incomplete);
            // An empty selection may be deliberate. Only fill a recorded gap.
            if (!previous?.missingOptions) {
                delete system.degreeOfSuccessOptions;
                origin.missingOptions = false;
            }
            if (match.incomplete) {
                // A legacy spell's single tick may have been entered deliberately.
                const needsDuration = previous?.missingDuration === true;
                if (!needsDuration || origin.missingDuration) delete system.castDuration;
                origin.missingDuration &&= needsDuration;
            }
        }

        const templates = library
            .get(spell)
            ?.map((group) => group.filter((item) => item instanceof SplittermondSpellItem));
        if (templates?.length) fillGaps(system, current, templates, descriptionKey, origin);
        // Only a new spell without dice has known defaults. Older spells may have explicit choices.
        if (!current && !system.damage?.stringInput) {
            origin.missingDamageType = true;
            origin.missingCostType = true;
        }
        return {
            ...spell,
            ...(current && { _id: current.id, name: current.name }),
            system,
            flags: genesisSpellFlags({ ...origin, ...(separate && { "-=additional": null }) }),
        };
    });
}

type SpellChanges = DeepPartial<DataModelConstructorInput<SpellDataModelType>>;

function preserveExisting(
    system: SpellChanges,
    saved: SpellDataModelType,
    descriptionKey: string,
    incomplete: boolean
) {
    delete system.features;
    for (const key of textFields) {
        if (!system[key]?.trim() || (incomplete && saved[key])) delete system[key];
    }
    if (
        !hasDescription(system.description, descriptionKey) ||
        (incomplete && hasDescription(saved.description, descriptionKey))
    ) {
        delete system.description;
    }
    if (!system.damage?.stringInput || (incomplete && saved.damage.stringInput)) delete system.damage;
    if (!system.difficulty?.trim()) delete system.difficulty;
    if (!incomplete) return;

    delete system.skill;
    if (validSpellGrade(saved.skillLevel) || system.skillLevel === null) delete system.skillLevel;
    if (validSpellCosts(saved.costs) || !system.costs?.trim()) delete system.costs;
    if (saved.difficulty && validSpellDifficulty(saved.difficulty)) delete system.difficulty;
}

function damageFormula(value: string) {
    return toRollFormula(value).replace(/\s/g, "");
}

// Compare labels without resolving links or inserting template HTML into the sheet.
function descriptionText(value: string) {
    const template = document.createElement("template");
    template.innerHTML = value;
    if (template.content.querySelector("img, audio, video, iframe, svg")) return;
    for (const block of template.content.querySelectorAll("p, br, div, li")) block.after(" ");
    return template.content.textContent
        .replace(/@UUID\[[^\]\r\n]+\]\{([^{}\r\n]+)\}/g, "$1")
        .replace(/\s+/g, " ")
        .trim();
}

function matchingDescription(group: SplittermondSpellItem[]) {
    const descriptions = [...new Set(group.map((item) => item.system.description ?? ""))];
    if (descriptions.length === 1) return group[0];
    const text = descriptionText(descriptions[0]);
    if (!text || descriptions.slice(1).some((value) => descriptionText(value) !== text)) return;

    // Retain links and formatting regardless of the order packs loaded in.
    const [best] = descriptions.sort(
        (a, b) =>
            Number(b.includes("@UUID[")) - Number(a.includes("@UUID[")) || b.length - a.length || a.localeCompare(b)
    );
    return group.find((item) => item.system.description === best);
}

function fillGaps(
    system: SpellChanges,
    current: SplittermondSpellItem | undefined,
    entries: SplittermondSpellItem[][],
    descriptionKey: string,
    origin: GenesisSpellOrigin
) {
    // Only copy missing details. School and grade always belong to the character.
    const existing = { ...current?.system, ...system };
    // A lower priority source can fill an empty field, never settle a conflict.
    function agreed<K extends keyof SpellDataModelType>(key: K, present: (item: SplittermondSpellItem) => boolean) {
        const group = entries.find((items) => items.some(present));
        if (!group || !group.every(present)) return;
        if (key === "description" && group.length > 1) return matchingDescription(group)?.system[key];
        const [first, ...others] = group;
        const value = first.system[key];
        return others.every((other) => JSON.stringify(other.system[key]) === JSON.stringify(value)) ? value : undefined;
    }
    if (origin.missingDuration) {
        const duration = agreed("castDuration", () => true);
        if (duration) {
            system.castDuration = duration.toObject();
            origin.missingDuration = false;
        }
    }
    if (origin.missingOptions) {
        const options = agreed("degreeOfSuccessOptions", (item) => !item.genesisSpell?.missingOptions);
        if (options) {
            system.degreeOfSuccessOptions = options;
            origin.missingOptions = false;
        }
    }
    for (const key of [...textFields, "effectArea", "spellType", "costs", "difficulty"] as const) {
        if (existing[key]?.trim()) continue;
        const value = agreed(key, (item) => !!item.system[key]?.trim());
        if (
            !value ||
            (key === "costs" && !validSpellCosts(value)) ||
            (key === "difficulty" && !validSpellDifficulty(value))
        )
            continue;
        system[key] = value;
    }
    if (!hasDescription(existing.description, descriptionKey)) {
        const description = agreed("description", (item) => hasDescription(item.system.description, descriptionKey));
        if (description) system.description = description;
    }
    // Genesis supplies dice, but no damage or cost type. Keep all three on the same template.
    const damage = existing.damage?.stringInput;
    const hasDice = (item: SplittermondSpellItem) => !!item.system.damage.stringInput;
    const dice = agreed("damage", hasDice);
    if (dice?.stringInput && (!damage || damageFormula(damage) === damageFormula(dice.stringInput))) {
        if (!damage) system.damage = dice.toObject();
        const damageType = agreed("damageType", hasDice);
        const costType = agreed("costType", hasDice);
        if ((!current || current.genesisSpell?.missingDamageType) && damageType !== undefined)
            system.damageType = damageType;
        if ((!current || current.genesisSpell?.missingCostType) && costType !== undefined) system.costType = costType;
    }
    if (!existing.features?.internalFeatureList?.length) {
        const features = agreed("features", (item) => item.system.features.internalFeatureList.length > 0);
        if (features) system.features = features.toObject();
    }
}
