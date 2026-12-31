import { parseCostString } from "module/util/costs/costParser";
import type { SpellDataModelType } from "./dataModel/SpellDataModel";

interface GenesisSchool {
    school: string;
    grade: number;
    value?: number;
}

// Import provenance only. In particular, the required duration model defaults to one tick.
export interface GenesisSpellOrigin extends GenesisSchool {
    id: string;
    missingDuration: boolean;
    additional?: GenesisSchool;
}

export function genesisSpellFlags(origin: GenesisSpellOrigin) {
    return { splittermond: { genesisSpell: origin } };
}

export function validSpellGrade(grade: number | null): grade is number {
    return grade !== null && Number.isInteger(grade) && grade >= 0 && grade <= 5;
}

export function validSpellCosts(costs: string | null) {
    return !!costs && !/[-/]/.test(costs) && !parseCostString(costs).asPrimaryCost().isZero();
}

export function validSpellDifficulty(difficulty: string) {
    return /^(?:\d+|gw|vtd|kw)$/i.test(difficulty.trim());
}

export function spellIssues(
    { skillLevel, costs, difficulty }: Pick<SpellDataModelType, "skillLevel" | "costs" | "difficulty">,
    origin: GenesisSpellOrigin
) {
    const issues: string[] = [];
    if (!validSpellGrade(skillLevel)) issues.push("invalidSkillLevel");
    if (!validSpellCosts(costs)) issues.push("invalidFocusCosts");
    if (origin.missingDuration) issues.push("missingDuration");
    if (difficulty && !validSpellDifficulty(difficulty)) issues.push("invalidDifficulty");
    return issues;
}
