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

export type ImportedSpell = NonNullable<ReturnType<typeof genesisSpellImport>>;

export function genesisSpellImport(genesisSpell: GenesisSpell) {
    const duration = parseCastDuration(genesisSpell.castDuration);
    const damage: string | null = findDamageInDescription(genesisSpell.longDescription);
    const skill: SplittermondSkill = findSkill(genesisSpell) ?? "arcanelore";
    const mappedSkill = {
        type: "spell" as const,
        name: genesisSpell.name,
        flags: genesisSpellFlags({
            id: genesisSpell.id,
            school: genesisSpell.school,
            grade: genesisSpell.schoolGrade,
            value: genesisSpell.value,
            missingDuration: !duration,
            missingOptions: !genesisSpell.enhancementOptions?.trim(),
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
