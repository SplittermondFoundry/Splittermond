import { splittermond } from "../../config";
import { initMapper } from "../../util/LanguageMapper";
import { genesisSpellFlags, validSpellGrade } from "module/item/genesisSpell";
import { DamageModel } from "../../item/dataModel/propertyModels/DamageModel";
import { foundryApi } from "../../api/foundryApi";
import { CastDurationModel, parseCastDuration } from "module/item/dataModel/propertyModels/CastDurationModel";
import type { SplittermondSkill } from "module/config/skillGroups";
import { itemIcon } from "./equipmentImport";

const skillMapper = initMapper(splittermond.skillGroups.magic)
    .withTranslator((t) => `splittermond.skillLabel.${t}`)
    .andOtherMappers((t) => `splittermond.skillAbbreviation.${t}`)
    .build();

/**
 * ONLY USE FOR TESTING PURPOSES!
 */
export function clearSkillMapper() {
    if ("clear" in skillMapper && typeof skillMapper.clear === "function") skillMapper.clear();
}

export interface GenesisSpell {
    longDescription: string;
    name: string;
    id: string;
    school: string;
    schoolGrade: number;
    value?: number;
    page?: string;
    focus: string;
    difficulty: string;
    castRange: string;
    castDuration: string;
    spellDuration: string;
    enhancement: string;
    enhancementDescription: string | null;
    enhancementOptions?: string | null;
}

function schoolData(spell: GenesisSpell) {
    return { school: spell.school, grade: spell.schoolGrade, value: spell.value };
}

function details({ school, schoolGrade, ...rest }: GenesisSpell): Record<string, unknown> {
    return rest;
}

function sameSpell(a: GenesisSpell, b: GenesisSpell) {
    const left = details(a);
    const right = details(b);
    return (
        Object.keys(left).length === Object.keys(right).length &&
        Object.entries(left).every(([key, value]) => value === right[key])
    );
}

export function groupGenesisSpells(spells: GenesisSpell[]) {
    const linked = new Map<GenesisSpell, GenesisSpell>();
    for (const extra of spells) {
        if (extra.school !== "Arkane Kunde" || extra.schoolGrade !== -1 || !extra.id?.trim()) continue;
        const matches = spells.filter(
            (spell) =>
                spell.id === extra.id &&
                spell.school !== extra.school &&
                validSpellGrade(spell.schoolGrade) &&
                sameSpell(extra, spell)
        );
        if (matches.length === 1 && !linked.has(matches[0])) linked.set(matches[0], extra);
    }
    const extras = new Set(linked.values());
    return spells.filter((spell) => !extras.has(spell)).map((spell) => ({ spell, additional: linked.get(spell) }));
}

export type ImportedSpell = NonNullable<ReturnType<typeof genesisSpellImport>>;

export function genesisSpellImport(genesisSpell: GenesisSpell, additional?: GenesisSpell) {
    const duration = parseCastDuration(genesisSpell.castDuration);
    const damage: string | null = findDamageInDescription(genesisSpell.longDescription);
    const skill: SplittermondSkill = findSkill(genesisSpell) ?? "arcanelore";
    const mappedSkill = {
        type: "spell" as const,
        name: genesisSpell.name,
        flags: genesisSpellFlags({
            id: genesisSpell.id,
            ...schoolData(genesisSpell),
            missingDuration: !duration,
            missingOptions: !genesisSpell.enhancementOptions?.trim(),
            ...(additional && { additional: schoolData(additional) }),
        }),
        img: itemIcon(splittermond.icons.spell, genesisSpell.id),
        system: {
            description: genesisSpell.longDescription,
            source: genesisSpell.page,
            skill,
            skillLevel: validSpellGrade(genesisSpell.schoolGrade) ? genesisSpell.schoolGrade : null,
            costs: genesisSpell.focus,
            difficulty: genesisSpell.difficulty,
            damage: { stringInput: damage },
            range: genesisSpell.castRange,
            castDuration: (duration ? new CastDurationModel(duration) : CastDurationModel.empty()).toObject(),
            effectDuration: genesisSpell.spellDuration,
            features: { internalFeatureList: [] },
            enhancementCosts: genesisSpell.enhancement,
            enhancementDescription: genesisSpell.enhancementDescription,
            degreeOfSuccessOptions: {
                castDuration: isPresentIn(genesisSpell.enhancementOptions, "Auslösezeit"),
                consumedFocus: isPresentIn(genesisSpell.enhancementOptions, "Verzehrter Fokus"),
                exhaustedFocus: isPresentIn(genesisSpell.enhancementOptions, "Erschöpfter Fokus"),
                channelizedFocus: isPresentIn(genesisSpell.enhancementOptions, "Kanalisierter Fokus"),
                effectDuration: isPresentIn(genesisSpell.enhancementOptions, "Wirkungsdauer"),
                damage: isPresentIn(genesisSpell.enhancementOptions, "Schaden"),
                range: isPresentIn(genesisSpell.enhancementOptions, "Reichweite"),
                effectArea: isPresentIn(genesisSpell.enhancementOptions, "Wirkungsbereich"),
            },
        },
    };
    try {
        new DamageModel(mappedSkill.system.damage);
    } catch {
        foundryApi.warnUser("splittermond.genesisImport.spellValidation.invalidDamage", {
            spellName:
                genesisSpell.name || foundryApi.localize("splittermond.genesisImport.spellValidation.nameUnknown"),
        });
        return null;
    }
    return mappedSkill;
}

export function hasSpellDescription(text: string | null | undefined, id: string) {
    if (!text?.trim()) return false;
    // A Genesis licence notice is a placeholder. Keep any text added to it.
    const lines = text.trim().split(/\r?\n/);
    return !(
        lines.length === 3 &&
        lines[0] === "Du hast keine Lizenz beim Uhrwerk Verlag gekauft." &&
        lines[1] === `Key: spell.${id}.descr` &&
        /^siehe .+, S\.\s*\d+$/.test(lines[2])
    );
}

function findDamageInDescription(description: string) {
    const regularDamage = /([1-9]+[wWdD][0-9]{1,2}[ \-+0-9]*)/.exec(description)?.[0];
    const damage = regularDamage ?? findDamageWithOmittedLeadingNumber(description);
    return damage?.trim() ?? null;
}

function findDamageWithOmittedLeadingNumber(description: string) {
    const damage = /([0-9]*[wWdD][0-9]{1,2}[ \-+0-9]*\s*?)/.exec(description)?.[0];
    if (!damage) {
        return null;
    } else if (/^[0-9]/.test(damage)) {
        //has leading number
        return damage;
    } else {
        return `1${damage}`;
    }
}

function findSkill(genesisSpell: GenesisSpell) {
    if (genesisSpell.school === "Arkane Kunde") {
        return "arcanelore";
    } else {
        return skillMapper().toCode(genesisSpell.school);
    }
}

function isPresentIn(enhancementOptions: string | null | undefined, option: string): boolean {
    const foundOption = enhancementOptions?.search(option) ?? -1; //assume no string means not present
    return foundOption >= 0;
}
