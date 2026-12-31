import type SplittermondSpellItem from "module/item/spell";
import { genesisSpellFlags, spellIssues } from "module/item/genesisSpell";
import type { genesisSpellImport } from "./spellImport";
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

export function updateSpell({
    spell,
    current,
    incomplete,
}: ReturnType<typeof matchSpells>["matches"][number]): ImportedItem {
    if (!current) return spell;
    const origin = spell.flags.splittermond.genesisSpell;
    const previous = current.genesisSpell;
    const saved = current.system;
    const system: Partial<Spell["system"]> = { ...spell.system };
    const changes = { type: spell.type, _id: current.id, name: current.name, system, flags: spell.flags };

    // Blank export fields must not erase manual additions. An incomplete export can only fill gaps.
    for (const key of [
        "description",
        "source",
        "range",
        "effectDuration",
        "enhancementCosts",
        "enhancementDescription",
    ] as const) {
        if (!system[key]?.trim() || (incomplete && saved[key])) delete system[key];
    }
    if (!system.damage?.stringInput || (incomplete && saved.damage.stringInput)) delete system.damage;
    delete system.features;
    if (!system.difficulty?.trim()) delete system.difficulty;
    if (incomplete) {
        delete system.skill;
        delete system.degreeOfSuccessOptions;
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
