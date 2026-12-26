import { toRollFormula } from "./util";

// Each additive term scales separately. Burning 2 rolls two dice instead of doubling one result.
const term = /(\d+)(d[1-9]\d*|GS|HL)?/gi;
const formula = new RegExp("^" + term.source + "(?:\\s*[+-]\\s*" + term.source + ")*$", "i");

export function isConditionDamage(input: string) {
    return !input || formula.test(toRollFormula(input));
}

export function conditionDamageFormula(input: string, healthPoints: number, multiplier: number) {
    return toRollFormula(input).replace(term, (_, count: string, unit: string | undefined) => {
        const amount = Number(count) * multiplier;
        if (unit?.startsWith("d")) return amount + unit;
        return String(unit ? amount * healthPoints : amount);
    });
}
