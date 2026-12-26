import { expect } from "chai";
import { describe, it } from "mocha";
import { conditionDamageFormula, isConditionDamage } from "module/util/damage/conditionDamage";

describe("Condition damage", () => {
    for (const [input, level, formula] of [
        ["3", 2, "6"],
        ["1W6", 3, "3d6"],
        ["1d6+2", 2, "2d6+4"],
        ["1GS", 1, "8"],
        ["2HL", 1, "16"],
        ["1gs + 1w6 - 2", 1, "8 + 1d6 - 2"],
    ] as const) {
        it("resolves " + input + " for " + level + " application(s) using eight points per health level", () => {
            expect(isConditionDamage(input)).to.be.true;
            expect(conditionDamageFormula(input, 8, level)).to.equal(formula);
        });
    }

    it("allows clearing the formula", () => {
        expect(isConditionDamage("")).to.be.true;
    });

    for (const input of ["1GSfoo", "1W0", "1W", "2HL+", "1GS 2", "1.5GS"]) {
        it("rejects " + input, () => {
            expect(isConditionDamage(input)).to.be.false;
        });
    }
});
