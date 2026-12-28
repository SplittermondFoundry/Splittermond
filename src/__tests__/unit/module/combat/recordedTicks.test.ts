import { expect } from "chai";
import {
    recordedTickRange,
    defeatTimeDelta,
    freeTurnChange,
    isRecordedTicks,
    roundTickChange,
    skipRecordedTicks,
} from "module/combat/recordedTicks";
import { CombatPauseType } from "module/combat";

describe("Recorded combat ticks", () => {
    it("accepts only complete, strictly ordered tick intervals", () => {
        expect(isRecordedTicks([7, 12, 15, 18])).to.be.true;
        expect(isRecordedTicks([7, 12, 15])).to.be.false;
        expect(isRecordedTicks([7, 12, 10, 18])).to.be.false;
        expect(isRecordedTicks([7, 12.5])).to.be.false;
    });

    it("does not charge a rejoin or establish a range for ordinary movement", () => {
        expect(recordedTickRange(null, 8, 8, 0, true)).to.be.null;
        expect(recordedTickRange(null, 7, 12, 2.5, false)).to.be.null;
    });

    it("combines adjacent steps while a fighter is defeated", () => {
        const first = recordedTickRange(null, -5, 0, 2.5, true);
        expect(recordedTickRange(first, 0, 2, 1, true)).to.deep.equal([-5, 2]);
    });

    it("does not request another write when catching up while someone else is defeated", () => {
        const range = [7, 12] as const;
        expect(recordedTickRange(range, 8, 12, 2, true)).to.equal(range);
    });

    it("keeps the recorded steps when correcting only skipped ticks", () => {
        const range = [7, 12] as const;
        expect(recordedTickRange(range, 15, 13, -1, true)).to.equal(range);
    });

    it("counts separated steps in both directions without charging the skipped ticks", () => {
        const steps = recordedTickRange([7, 12], 15, 18, 1.5, true);
        expect(defeatTimeDelta(steps, 18, 8, CombatPauseType.wait)).to.equal(-3.5);
        expect(defeatTimeDelta(steps, 8, 18, CombatPauseType.wait)).to.equal(3.5);
        expect(defeatTimeDelta(steps, 12, 15, CombatPauseType.wait)).to.equal(0);
    });

    it("joins separated steps when the skipped ticks are later played", () => {
        const steps = recordedTickRange([7, 12], 15, 18, 1.5, true);
        expect(recordedTickRange(steps, 9, 16, 3.5, true)).to.deep.equal([7, 18]);
    });

    it("preserves the paid endpoint across free edits and skips only the part beyond it", () => {
        const ranges = [7, 25];
        expect(freeTurnChange(ranges, 20, 12)).to.deep.equal({ ranges, paidThrough: 20 });
        expect(freeTurnChange(ranges, 12, 17, 20)).to.be.undefined;
        expect(freeTurnChange(ranges, 17, 20, 20)).to.equal(ranges);
        expect(freeTurnChange(ranges, 17, 23, 20)).to.deep.equal([7, 20, 23, 25]);
    });

    it("only keeps an endpoint when moving back through paid ticks, including tick zero", () => {
        const ranges = [-4, 0, 3, 5];
        expect(freeTurnChange(ranges, 3, 0)).to.be.undefined;
        expect(freeTurnChange(ranges, 0, -2)).to.deep.equal({ ranges, paidThrough: 0 });
        expect(freeTurnChange(ranges, -2, 4, 0)).to.deep.equal([-4, 0, 4, 5]);
    });

    it("leaves both sides of a reroll available for later defeat changes", () => {
        const steps = skipRecordedTicks([7, 25], 20, 23);
        expect(steps).to.deep.equal([7, 20, 23, 25]);
        expect(defeatTimeDelta(steps, 23, 8, CombatPauseType.wait)).to.equal(-6);
        expect(defeatTimeDelta(steps, 23, 25, CombatPauseType.wait)).to.equal(1);
    });

    it("removes only the overlapping sections of separate steps, including tick zero", () => {
        const steps = skipRecordedTicks([-5, 2, 4, 6, 8, 12], 0, 10);
        expect(steps).to.deep.equal([-5, 0, 10, 12]);
        expect(skipRecordedTicks(steps, -5, 12)).to.be.null;
    });

    it("avoids a flag write when a reroll skips no recorded ticks", () => {
        const steps = [7, 12, 15, 18] as const;
        expect(skipRecordedTicks(steps, 8, 8)).to.equal(steps);
        expect(skipRecordedTicks(steps, 12, 15)).to.equal(steps);
        expect(skipRecordedTicks(steps, 18, 25)).to.equal(steps);
    });

    it("trims only the part after a manual correction", () => {
        const steps = recordedTickRange([7, 12], 15, 18, 1.5, true);
        expect(recordedTickRange(steps, 18, 14, -2, true)).to.deep.equal([7, 12]);
    });

    it("drops the old range across unrecorded movement", () => {
        const paused = recordedTickRange([7, 9], 9, 12, 0, true);
        expect(paused).to.be.null;
        expect(recordedTickRange(paused, 12, 13, 0.5, true)).to.deep.equal([12, 13]);
    });

    it("clears the recorded range on a player step without elapsed time but keeps it on a rejoin", () => {
        const range = [7, 12] as const;
        expect(recordedTickRange(range, 8, 8, 0, true)).to.equal(range);
        expect(recordedTickRange(range, null, 12, 0, true)).to.be.null;
    });

    it("keeps the previous endpoint during a partial return and clears it when caught up", () => {
        const partial = recordedTickRange([7, 12], 8, 9, 0.5, false);
        expect(partial).to.deep.equal([7, 12]);
        expect(recordedTickRange(partial, 9, 12, 1.5, false)).to.be.null;
    });

    it("keeps the open interval when a step within it is undone", () => {
        const range = [7, 12] as const;
        const advanced = recordedTickRange(range, 8, 9, 0.5, false);
        expect(recordedTickRange(advanced, 9, 8, -0.5, false)).to.equal(range);
        expect(recordedTickRange(range, 9, 8, -0.5, true)).to.equal(range);
    });

    it("keeps the paid endpoint on a corrected step and releases it on catching up", () => {
        const range = [7, 25] as const;
        expect(roundTickChange(range, 25, { to: 21, delta: 0.5, defeated: true })).to.be.undefined;
        expect(roundTickChange(range, 25, { to: 20, delta: -0.5, defeated: true })).to.be.undefined;
        expect(roundTickChange(range, 25, { to: 25, delta: 2.5, defeated: true })).to.equal(range);
    });

    it("distinguishes a free reroll from a step with the clock paused", () => {
        const range = [7, 25] as const;
        const step = { to: 23, delta: 0, defeated: true };
        expect(roundTickChange(range, undefined, { ...step, rerollFrom: 20 })).to.deep.equal([7, 20, 23, 25]);
        expect(roundTickChange(range, undefined, step)).to.be.null;
    });

    it("shortens the recorded interval when the GM corrects an initiative", () => {
        expect(recordedTickRange([7, 12], 12, 10, -1, true)).to.deep.equal([7, 10]);
        expect(recordedTickRange([7, 12], 12, 6, -3, true)).to.be.null;
    });

    it("limits both directions to ticks that were actually counted", () => {
        expect(defeatTimeDelta([8, 13], 13, 7, CombatPauseType.wait)).to.equal(-2.5);
        expect(defeatTimeDelta([8, 13], 7, 15, CombatPauseType.wait)).to.equal(2.5);
        expect(defeatTimeDelta(null, 12, 8, CombatPauseType.wait)).to.equal(0);
        expect(defeatTimeDelta([7, 12], 8, CombatPauseType.wait, CombatPauseType.wait)).to.equal(0);
    });
});
