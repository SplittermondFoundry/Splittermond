import { describe, it } from "mocha";
import { expect } from "chai";
import { effectTime } from "module/activeEffect/effectTime";

describe("Timed effect boundaries", () => {
    const ticks = { value: 3, units: "rounds", expiry: "roundEnd", seconds: null };
    it("counts odd ticks exactly across zero and includes the target tick for roundEnd", () => {
        expect(effectTime(ticks, -0.5, 0.5)).to.deep.equal({
            seconds: 1.5,
            secondsRemaining: 0.5,
            remaining: 1,
            expired: false,
        });
        expect(effectTime(ticks, -0.5, 1)).to.include({ remaining: 0, expired: false });
        expect(effectTime(ticks, -0.5, 1.5)).to.include({ remaining: 0, expired: true });
    });

    it("does not grant another tick without roundEnd", () => {
        expect(effectTime({ ...ticks, expiry: null }, 0, 1.5)?.expired).to.equal(true);
    });

    it("uses the calendar's duration in seconds and returns the remaining configured units", () => {
        const month = { value: 1, units: "months", expiry: null, seconds: 28 * 86400 };
        expect(effectTime(month, 0.5, 14 * 86400 + 0.5)?.remaining).to.equal(0.5);
        expect(effectTime(month, 0.5, 28 * 86400 + 0.5)?.expired).to.equal(true);
    });

    for (const value of [null, 0, Infinity]) {
        it(`leaves durations with value ${value} to Foundry`, () => {
            expect(effectTime({ ...ticks, value }, 0, 60)).to.equal(null);
        });
    }
});
