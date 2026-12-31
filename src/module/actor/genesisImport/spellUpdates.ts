import type SplittermondSpellItem from "module/item/spell";
import {
    type GenesisSpellOrigin,
    genesisSpellFlags,
    spellIssues,
    validSpellCosts,
    validSpellDifficulty,
    validSpellGrade,
} from "module/item/genesisSpell";
import {
    type GenesisSpell,
    type ImportedSpell,
    genesisSpellImport,
    groupGenesisSpells,
    hasSpellDescription,
} from "./spellImport";
import type { DataModelConstructorInput, DeepPartial } from "module/api/DataModel";
import type { SpellDataModelType } from "module/item/dataModel/SpellDataModel";
import { spellLibrary } from "./spellLibrary";
import { toRollFormula } from "module/util/damage/util";
import type { ImportedItem } from "./characterImport";

function sameOrigin(origin: GenesisSpellOrigin | undefined, id: string, school: string, grade: number) {
    return !!origin && origin.id === id && origin.school === school && origin.grade === grade;
}

function importSpells(existing: SplittermondSpellItem[], entries: GenesisSpell[]) {
    const spells: { spell: ImportedSpell; updateOnly: boolean }[] = [];
    for (const { spell, additional } of groupGenesisSpells(entries)) {
        const primary = genesisSpellImport(spell, additional);
        if (!primary) continue;
        spells.push({ spell: primary, updateOnly: false });
        // A confirmed overwrite uses the export grouping. Updates must also match an existing standalone relic.
        if (!additional) continue;
        const { id, school, schoolGrade } = additional;
        if (existing.some((item) => sameOrigin(item.genesisSpell, id, school, schoolGrade))) {
            const relic = genesisSpellImport(additional);
            if (relic) spells.push({ spell: relic, updateOnly: true });
        }
    }
    return spells;
}

export function matchSpells(existing: SplittermondSpellItem[], entries: GenesisSpell[]) {
    const unmatched = new Set(existing.map((item) => item.id));
    const matches = importSpells(existing, entries).map(({ spell, updateOnly }) => {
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
            updateOnly,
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

export async function prepareSpells(matches: SpellMatch[], update: boolean): Promise<ImportedItem[]> {
    if (update) {
        // A name match must keep its known ID for both template selection and subsequent imports.
        for (const { spell, current } of matches) {
            const origin = spell.flags.splittermond.genesisSpell;
            const savedId = current?.genesisSpell?.id;
            if (savedId && !origin.id?.trim()) origin.id = savedId;
        }
    } else {
        matches = matches.filter((match) => !match.updateOnly);
    }
    const library = await spellLibrary(matches.map(({ spell }) => spell));
    return matches.map((match) => {
        const { spell } = match;
        const origin = { ...spell.flags.splittermond.genesisSpell };
        const current = update ? match.current : undefined;
        const previous = current?.genesisSpell;
        const system: SpellChanges = { ...spell.system };
        const additional = origin.additional ?? previous?.additional;
        const separate =
            additional &&
            matches.some(({ spell, updateOnly }) => {
                if (origin.additional && !updateOnly) return false;
                const other = spell.flags.splittermond.genesisSpell;
                return sameOrigin(other, origin.id, additional.school, additional.grade);
            });
        if (separate) {
            delete origin.additional;
        } else if (previous?.additional) {
            origin.additional = { ...(origin.additional ?? previous.additional), retained: !origin.additional };
        }
        if (current) {
            preserveExisting(system, current.system, origin.id, match.incomplete);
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

        const entry = library.get(spell);
        if (entry) {
            const template = entry.system;
            fillGaps(system, current, template, origin.id);
            if (origin.missingOptions && hasTemplateOptions(entry)) {
                system.degreeOfSuccessOptions = template.degreeOfSuccessOptions;
                origin.missingOptions = false;
            }
            // A template's 1T is indistinguishable from the mandatory model default.
            if (origin.missingDuration && !isDefaultDuration(template.castDuration)) {
                system.castDuration = template.castDuration.toObject();
                origin.missingDuration = false;
            }
        }
        // Only a new spell without dice has known defaults. Older spells may have explicit choices.
        if (!current && !system.damage?.stringInput) {
            origin.missingDamageType = true;
            origin.missingCostType = true;
        }
        return {
            ...spell,
            ...(current && { _id: current.id, name: current.name }),
            system,
            flags: genesisSpellFlags({ ...origin, ...(separate && previous?.additional && { "-=additional": null }) }),
        };
    });
}

type SpellChanges = DeepPartial<DataModelConstructorInput<SpellDataModelType>>;

function isDefaultDuration(duration: SpellDataModelType["castDuration"]) {
    return duration.value === 1 && duration.unit === "T";
}

function hasTemplateOptions(entry: SplittermondSpellItem) {
    const missing = entry.genesisSpell?.missingOptions;
    if (missing !== undefined) return !missing;
    // A spell created with costs alone already has the casting time option checked.
    const { castDuration, ...other } = entry.degreeOfSuccessOptions;
    return !castDuration || Object.values(other).some(Boolean);
}

function preserveExisting(system: SpellChanges, saved: SpellDataModelType, id: string, incomplete: boolean) {
    delete system.features;
    for (const key of textFields) {
        if (!system[key]?.trim() || (incomplete && saved[key])) delete system[key];
    }
    if (!hasSpellDescription(system.description, id) || (incomplete && hasSpellDescription(saved.description, id))) {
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
    template: SpellDataModelType,
    id: string
) {
    // Only copy missing details. School and grade always belong to the character.
    const existing = { ...current?.system, ...system };
    for (const key of [...textFields, "effectArea", "spellType"] as const) {
        if (!existing[key]?.trim() && template[key]?.trim()) system[key] = template[key];
    }
    if (!existing.costs?.trim() && validSpellCosts(template.costs)) system.costs = template.costs;
    if (!existing.difficulty?.trim() && template.difficulty && validSpellDifficulty(template.difficulty)) {
        system.difficulty = template.difficulty;
    }
    if (!hasSpellDescription(existing.description, id) && hasSpellDescription(template.description, id)) {
        system.description = template.description;
    }
    const damage = existing.damage?.stringInput;
    const templateDamage = template.damage.stringInput;
    // Genesis supplies dice, but no damage or cost type.
    if (templateDamage && (!damage || damageFormula(damage) === damageFormula(templateDamage))) {
        if (!damage) system.damage = template.damage.toObject();
        if (!current || current.genesisSpell?.missingDamageType) system.damageType = template.damageType;
        if (!current || current.genesisSpell?.missingCostType) system.costType = template.costType;
    }
    if (!existing.features?.internalFeatureList?.length && template.features.internalFeatureList.length) {
        system.features = template.features.toObject();
    }
}
