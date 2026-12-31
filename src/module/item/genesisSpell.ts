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
    missingOptions?: boolean;
    missingDamageType?: boolean;
    missingCostType?: boolean;
    additional?: GenesisSchool & { retained?: boolean };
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

const spellIssueCodes = ["invalidSkillLevel", "invalidFocusCosts", "missingDuration", "invalidDifficulty"] as const;
export type SpellIssue = (typeof spellIssueCodes)[number];

export function spellIssues(
    { skillLevel, costs, difficulty }: Pick<SpellDataModelType, "skillLevel" | "costs" | "difficulty">,
    origin: GenesisSpellOrigin
) {
    const issues: SpellIssue[] = [];
    if (!validSpellGrade(skillLevel)) issues.push("invalidSkillLevel");
    if (!validSpellCosts(costs)) issues.push("invalidFocusCosts");
    if (origin.missingDuration) issues.push("missingDuration");
    if (difficulty && !validSpellDifficulty(difficulty)) issues.push("invalidDifficulty");
    return issues;
}
