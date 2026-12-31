import type SplittermondSpellItem from "module/item/spell";
import { genesisSpellFlags, spellIssues, validSpellCosts, validSpellDifficulty } from "module/item/genesisSpell";
import { type genesisSpellImport, hasSpellDescription } from "./spellImport";
import type { DataModelConstructorInput, DeepPartial } from "module/api/DataModel";
import type { SpellDataModelType } from "module/item/dataModel/SpellDataModel";
import { spellLibrary } from "./spellLibrary";
import type { ImportedItem } from "./characterImport";

type Spell = NonNullable<ReturnType<typeof genesisSpellImport>>;

export function matchSpells(existing: SplittermondSpellItem[], spells: Spell[]) {
    const unmatched = new Set(existing.map((item) => item.id));
    const matches = spells.map((spell) => {
        const origin = spell.flags.splittermond.genesisSpell;
        const candidates = existing.filter(
            (item) =>
                unmatched.has(item.id) &&
                (item.genesisSpell?.school
                    ? item.genesisSpell.school === origin.school
                    : item.system.skill === spell.system.skill)
        );
        const exact = candidates.filter((item) => origin.id && item.genesisSpell?.id === origin.id);
        const found = exact.length
            ? exact
            : candidates.filter(
                  (item) =>
                      (!item.genesisSpell?.id || !origin.id) &&
                      item.name.trim().toLowerCase() === spell.name.trim().toLowerCase()
              );
        const current = found.length === 1 ? found[0] : undefined;
        if (current) unmatched.delete(current.id);
        return { spell, current, incomplete: spellIssues(spell.system, origin).length > 0 };
    });
    return { matches, unmatched };
}

type SpellMatch = ReturnType<typeof matchSpells>["matches"][number];

const textFields = ["source", "range", "effectDuration", "enhancementCosts", "enhancementDescription"] as const;

export async function prepareSpells(matches: SpellMatch[], update: boolean): Promise<ImportedItem[]> {
    const lookup = await spellLibrary(matches.map(({ spell }) => spell.name));
    return matches.map((match) => {
        const item = update ? updateSpell(match) : match.spell;
        const origin = item.flags.splittermond.genesisSpell;
        const template = lookup(match.spell.name, origin.id);
        if (!template) return item;

        // Only copy missing spell details. School and grade belong to this character, even for relics.
        const saved = update ? match.current?.system : undefined;
        const system: DeepPartial<DataModelConstructorInput<SpellDataModelType>> = { ...item.system };
        const existing = { ...saved, ...system };
        for (const key of [...textFields, "effectArea", "spellType"] as const) {
            if (!existing[key]?.trim() && template[key]?.trim()) system[key] = template[key];
        }
        const hasCosts = validSpellCosts(template.costs);
        if (!existing.costs?.trim() && hasCosts) system.costs = template.costs;
        if (!existing.difficulty?.trim() && template.difficulty && validSpellDifficulty(template.difficulty)) {
            system.difficulty = template.difficulty;
        }
        if (
            !hasSpellDescription(existing.description, origin.id) &&
            hasSpellDescription(template.description, origin.id)
        ) {
            system.description = template.description;
        }
        if (!existing.damage?.stringInput && template.damage.stringInput) {
            system.damage = template.damage.toObject();
            if (!saved?.damageType || saved.damageType === "physical") system.damageType = template.damageType;
            if (!saved?.costType || saved.costType === "V") system.costType = template.costType;
        }
        if (!existing.features?.internalFeatureList?.length && template.features.internalFeatureList.length) {
            system.features = template.features.toObject();
        }
        if (!Object.values(existing.degreeOfSuccessOptions ?? {}).some(Boolean)) {
            system.degreeOfSuccessOptions = template.degreeOfSuccessOptions;
        }
        // Without costs a bare 1T may just be the mandatory model default.
        const duration = template.castDuration;
        if (origin.missingDuration && (hasCosts || duration.value !== 1 || duration.unit !== "T")) {
            system.castDuration = duration.toObject();
            return { ...item, system, flags: genesisSpellFlags({ ...origin, missingDuration: false }) };
        }
        return { ...item, system };
    });
}

function updateSpell({ spell, current, incomplete }: SpellMatch) {
    if (!current) return spell;
    const origin = spell.flags.splittermond.genesisSpell;
    const previous = current.genesisSpell;
    const saved = current.system;
    const system: Partial<Spell["system"]> = { ...spell.system };
    const changes = { type: spell.type, _id: current.id, name: current.name, system, flags: spell.flags };

    // Blank export fields must not erase manual additions. An incomplete export can only fill gaps.
    for (const key of textFields) {
        if (!system[key]?.trim() || (incomplete && saved[key])) delete system[key];
    }
    if (
        !hasSpellDescription(system.description, origin.id) ||
        (incomplete && hasSpellDescription(saved.description, origin.id))
    ) {
        delete system.description;
    }
    if (!system.damage?.stringInput || (incomplete && saved.damage.stringInput)) delete system.damage;
    delete system.features;
    if (!system.difficulty?.trim()) delete system.difficulty;
    if (incomplete || !Object.values(system.degreeOfSuccessOptions ?? {}).some(Boolean))
        delete system.degreeOfSuccessOptions;
    if (incomplete) {
        delete system.skill;
        const issues = current.importIssues;
        if (!issues.includes("invalidFocusCosts") || !system.costs) delete system.costs;
        if (!issues.includes("invalidSkillLevel") || system.skillLevel === null) delete system.skillLevel;
        if (!issues.includes("invalidDifficulty") && saved.difficulty) delete system.difficulty;
        if (!previous?.missingDuration || origin.missingDuration) delete system.castDuration;
        changes.flags = genesisSpellFlags({
            ...origin,
            missingDuration: !!previous?.missingDuration && origin.missingDuration,
        });
    }
    return changes;
}
