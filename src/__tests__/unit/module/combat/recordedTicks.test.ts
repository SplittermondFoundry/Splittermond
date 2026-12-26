import { expect } from "chai";
import { recordedTickRange, defeatTimeDelta } from "module/combat/recordedTicks";
import { CombatPauseType } from "module/combat";

describe("Recorded combat ticks", () => {
    it("does not charge a rejoin or establish a range for ordinary movement", () => {
        expect(recordedTickRange(null, 8, 8, 0, true)).to.be.null;
        expect(recordedTickRange(null, 7, 12, 2.5, false)).to.be.null;
    });

    it("combines adjacent steps while a fighter is defeated", () => {
        const first = recordedTickRange(null, -5, 0, 2.5, true);
        expect(recordedTickRange(first, 0, 2, 1, true)).to.deep.equal([-5, 2]);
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
