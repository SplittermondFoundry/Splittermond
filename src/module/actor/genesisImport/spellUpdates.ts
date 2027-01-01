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

        const templates = library.get(spell)?.filter((item) => item instanceof SplittermondSpellItem);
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

function fillGaps(
    system: SpellChanges,
    current: SplittermondSpellItem | undefined,
    entries: SplittermondSpellItem[],
    descriptionKey: string,
    origin: GenesisSpellOrigin
) {
    // Only copy missing details. School and grade always belong to the character.
    const existing = { ...current?.system, ...system };
    const [first, ...others] = entries;
    const template = first.system;
    // Compare serialized fields, including nested models, without choosing a winner on ties.
    function agreed(key: keyof SpellDataModelType) {
        return others.every((other) => JSON.stringify(other.system[key]) === JSON.stringify(template[key]));
    }
    if (origin.missingDuration && agreed("castDuration")) {
        system.castDuration = template.castDuration.toObject();
        origin.missingDuration = false;
    }
    if (
        origin.missingOptions &&
        entries.every((item) => !item.genesisSpell?.missingOptions) &&
        agreed("degreeOfSuccessOptions")
    ) {
        system.degreeOfSuccessOptions = template.degreeOfSuccessOptions;
        origin.missingOptions = false;
    }
    for (const key of [...textFields, "effectArea", "spellType"] as const) {
        if (!existing[key]?.trim() && template[key]?.trim() && agreed(key)) system[key] = template[key];
    }
    if (!existing.costs?.trim() && validSpellCosts(template.costs) && agreed("costs")) system.costs = template.costs;
    if (
        !existing.difficulty?.trim() &&
        template.difficulty &&
        validSpellDifficulty(template.difficulty) &&
        agreed("difficulty")
    ) {
        system.difficulty = template.difficulty;
    }
    if (
        !hasDescription(existing.description, descriptionKey) &&
        hasDescription(template.description, descriptionKey) &&
        agreed("description")
    ) {
        system.description = template.description;
    }
    const damage = existing.damage?.stringInput;
    const templateDamage = template.damage.stringInput;
    // Genesis supplies dice, but no damage or cost type.
    if (templateDamage && agreed("damage") && (!damage || damageFormula(damage) === damageFormula(templateDamage))) {
        if (!damage) system.damage = template.damage.toObject();
        if ((!current || current.genesisSpell?.missingDamageType) && agreed("damageType"))
            system.damageType = template.damageType;
        if ((!current || current.genesisSpell?.missingCostType) && agreed("costType"))
            system.costType = template.costType;
    }
    if (
        !existing.features?.internalFeatureList?.length &&
        template.features.internalFeatureList.length &&
        agreed("features")
    ) {
        system.features = template.features.toObject();
    }
}
