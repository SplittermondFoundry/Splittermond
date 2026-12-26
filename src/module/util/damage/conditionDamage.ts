import { toRollFormula } from "./util";

// Each additive term scales separately. Burning 2 rolls two dice instead of doubling one result.
const term = /(\d+)([wd][1-9]\d*|GS|HL)?/gi;
const formula = new RegExp("^" + term.source + "(?:\\s*[+-]\\s*" + term.source + ")*$", "i");

export function isConditionDamage(input: string) {
    return !input || formula.test(input);
}

export function hasHealthLevels(input: string) {
    return /GS|HL/i.test(input);
}

export function conditionDamageFormula(input: string, healthPoints: number, multiplier: number) {
    function scale(resolveLevels: boolean) {
        return input.replace(term, (_, count: string, unit: string = "") => {
            const amount = Number(count) * multiplier;
            return resolveLevels && hasHealthLevels(unit) ? String(amount * healthPoints) : amount + unit;
        });
    }

    return { formula: toRollFormula(scale(true)), healthFormula: hasHealthLevels(input) ? scale(false) : undefined };
}
