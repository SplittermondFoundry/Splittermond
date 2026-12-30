import { expect } from "chai";
import {
    recordedTickRange,
    defeatTimeDelta,
    tickState,
    isRecordedTicks,
    roundTickChange,
    skipRecordedTicks,
    turnTickChange,
    unrecordedTurnChange,
    shouldReconcileTurn,
} from "module/combat/recordedTicks";
import { CombatPauseType } from "module/combat";

describe("Recorded combat ticks", () => {
    it("accepts only complete, strictly ordered tick intervals", () => {
        expect(isRecordedTicks([7, 12, 15, 18])).to.be.true;
        expect(isRecordedTicks([7, 12, 15])).to.be.false;
        expect(isRecordedTicks([7, 12, 10, 18])).to.be.false;
        expect(isRecordedTicks([7, 12.5])).to.be.false;
    });

    it("does not establish a range for ordinary movement", () => {
        expect(recordedTickRange(null, 7, 12, false)).to.be.null;
    });

    it("combines adjacent steps while a fighter is defeated", () => {
        const first = recordedTickRange(null, -5, 0, true);
        expect(recordedTickRange(first, 0, 2, true)).to.deep.equal([-5, 2]);
    });

    it("does not request another write when catching up while someone else is defeated", () => {
        const range = [7, 12] as const;
        expect(recordedTickRange(range, 8, 12, true)).to.equal(range);
    });

    it("keeps the recorded steps when correcting only skipped ticks", () => {
        const range = [7, 12] as const;
        expect(recordedTickRange(range, 15, 13, true)).to.equal(range);
    });

    it("counts separated steps in both directions without charging the skipped ticks", () => {
        const steps = recordedTickRange([7, 12], 15, 18, true);
        expect(defeatTimeDelta(steps, 18, 8, CombatPauseType.wait)).to.equal(-3.5);
        expect(defeatTimeDelta(steps, 8, 18, CombatPauseType.wait)).to.equal(3.5);
        expect(defeatTimeDelta(steps, 12, 15, CombatPauseType.wait)).to.equal(0);
    });

    it("joins separated steps when the skipped ticks are later played", () => {
        const steps = recordedTickRange([7, 12], 15, 18, true);
        expect(recordedTickRange(steps, 9, 16, true)).to.deep.equal([7, 18]);
    });

    it("preserves the paid endpoint across free edits and skips only the part beyond it", () => {
        const ranges = [7, 25];
        expect(turnTickChange(ranges, 20, 12)).to.deep.include({ ranges, paidThrough: 20 });
        expect(turnTickChange({ ranges, paidThrough: 20 }, 12, 17)).to.be.undefined;
        expect(turnTickChange({ ranges, paidThrough: 20 }, 17, 20)).to.equal(ranges);
        expect(turnTickChange({ ranges, paidThrough: 20 }, 17, 23)).to.deep.equal([7, 20, 23, 25]);
    });

    it("only keeps an endpoint when moving back through paid ticks, including tick zero", () => {
        const ranges = [-4, 0, 3, 5];
        expect(turnTickChange(ranges, 3, 0)).to.be.undefined;
        expect(turnTickChange(ranges, 0, -2)).to.deep.include({ ranges, paidThrough: 0 });
        expect(turnTickChange({ ranges, paidThrough: 0 }, -2, 4)).to.deep.equal([-4, 0, 4, 5]);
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
        const steps = recordedTickRange([7, 12], 15, 18, true);
        expect(recordedTickRange(steps, 18, 14, true)).to.deep.equal([7, 12]);
    });

    it("drops the old range across unrecorded movement", () => {
        const paused = roundTickChange([7, 9], { to: 12, delta: 0, defeated: true });
        expect(paused).to.be.null;
        expect(recordedTickRange(null, 12, 13, true)).to.deep.equal([12, 13]);
    });

    it("preserves the flag on an unchanged reroll and skips redundant writes", () => {
        const range = [7, 12] as const;
        const step = { to: 8, delta: 0, defeated: true };
        expect(roundTickChange(range, { ...step, rerollFrom: 8 })).to.be.undefined;
        expect(roundTickChange(range, { ...step, to: 14, rerollFrom: 12 })).to.be.undefined;
        expect(roundTickChange(null, step)).to.be.undefined;
    });

    it("keeps a reversible edit when another roll leaves the acting tick unchanged", () => {
        const record = { ranges: [7, 12], edit: { id: "Bero", from: 8, to: 11 } };
        expect(roundTickChange(record, { to: 11, rerollFrom: 11, delta: 0, defeated: false })).to.be.undefined;
    });

    it("keeps the replay endpoint when another roll leaves the acting tick unchanged", () => {
        const record = { ranges: [7, 12], paidThrough: 12 };
        expect(roundTickChange(record, { to: 12, rerollFrom: 12, delta: 0, defeated: true })).to.be.undefined;
    });

    it("keeps the previous endpoint until play advances beyond it", () => {
        const partial = recordedTickRange([7, 12], 8, 9, false);
        expect(partial).to.deep.equal([7, 12]);
        const caughtUp = recordedTickRange(partial, 9, 12, false);
        expect(caughtUp).to.equal(partial);
        expect(recordedTickRange(caughtUp, 12, 13, false)).to.be.null;
    });

    function applyStep(...[record, step]: Parameters<typeof roundTickChange>) {
        const change = roundTickChange(record, step);
        return change === undefined ? record : change;
    }

    for (const to of [8, 10]) {
        it(`restores the original intervals when shortening a step past the endpoint to tick ${to}`, () => {
            const ranges = [7, 8, 9, 12];
            const move = { id: "Bero", to: 13, delta: 2.5, defeated: false };
            const after = applyStep(ranges, move);
            const correction = { ...move, to, delta: (to - move.to) / 2 };

            const restored = applyStep(after, correction);

            expect(tickState(restored).ranges).to.deep.equal(to === 8 ? ranges : [7, 12]);
        });
    }

    for (const to of [8, 9]) {
        it(`restores the paid tick when undoing a step from a free rewind to ${to}`, () => {
            const before = { ranges: [7, 12], paidThrough: 8 };
            const move = { id: "Bero", to, delta: (to - 7) / 2, defeated: false };
            const after = applyStep(before, move);
            const correction = { ...move, to: 7, delta: -move.delta };

            const restored = applyStep(after, correction);

            expect(tickState(restored)).to.deep.include(before);
        });
    }

    it("does not restore crossed intervals for another combatant or after play continues", () => {
        const move = { id: "Bero", to: 13, delta: 2.5, defeated: false };
        const after = applyStep([7, 12], move);
        const other = { ...move, id: "Enno", to: 8, delta: -2.5 };
        const next = { ...move, to: 14, delta: 0.5 };

        for (const step of [other, next, { ...next, delta: 0 }]) expect(applyStep(after, step)).to.be.null;
    });

    it("keeps the previous start when a step from before the interval is undone", () => {
        const move = { id: "Bero", to: 7, delta: 0.5, defeated: false };
        const before = { ranges: [7, 12], paidThrough: 8 };
        const after = applyStep(before, move);

        const restored = applyStep(after, { ...move, to: 6, delta: -0.5 });

        expect(tickState(restored)).to.deep.include(before);
    });

    it("discards the step but keeps the paid endpoint on a free edit below it", () => {
        const before = { ranges: [7, 12], paidThrough: 8 };
        const moved = applyStep(before, { id: "Bero", to: 7, delta: 0.5, defeated: false });

        const edited = turnTickChange(moved, 7, 6, { editId: "Bero" });

        expect(edited).to.deep.include({ ranges: [6, 12], paidThrough: 8, step: null });
        expect(turnTickChange(edited ?? null, 6, 7, { editId: "Bero" })).to.be.undefined;
    });

    it("distinguishes replaying a paid interval from reaching the same tick for the first time", () => {
        const range = [7, 12];
        const replay = roundTickChange(range, { to: 12, delta: 2, defeated: true });
        const first = roundTickChange(null, { to: 12, delta: 2.5, defeated: true });
        if (!replay || !first) throw new Error("Missing step");

        const correction = { to: 10, delta: -1, defeated: true };
        expect(roundTickChange(replay, correction)).to.deep.equal(range);
        expect(roundTickChange(first, correction)).to.deep.equal([7, 10]);
    });

    it("protects the pending correction only while another turn stays inside its gap", () => {
        const record = tickState({ ranges: [7, 12], edit: { id: "Bero", from: 8, to: 12 } });

        expect(shouldReconcileTurn(record, 12, 9, { editId: "Ayla" })).to.be.false;
        expect(shouldReconcileTurn(record, 9, 12)).to.be.false;
        expect(shouldReconcileTurn(record, 12, 8, { editId: "Bero" })).to.be.true;
        expect(shouldReconcileTurn(record, 12, 7, { editId: "Ayla" })).to.be.true;
        expect(shouldReconcileTurn(record, 9, 13)).to.be.true;
    });

    it("only accepts the matching correction when the leading tick stays unchanged", () => {
        const record = tickState({ ranges: [7, 12], edit: { id: "Bero", from: 8, to: 12 }, paidThrough: 8 });

        expect(shouldReconcileTurn(record, 7, 7, { editId: "Bero", editedTick: 8 })).to.be.true;
        expect(shouldReconcileTurn(record, 7, 7, { editId: "Ayla", editedTick: 8 })).to.be.false;
        expect(shouldReconcileTurn(record, 7, 7, { editId: "Bero", editedTick: 12 })).to.be.false;
        expect(shouldReconcileTurn(record, 7, 7, { editId: "Bero", editedTick: 13 })).to.be.false;
        const combined = { editId: "Bero", editedTick: 8, combinedDefeat: true };
        expect(shouldReconcileTurn(record, 9, 9, combined)).to.be.true;
    });

    for (const [before, after] of [
        [12, 10],
        [10, 12],
    ]) {
        it(`resizes the skipped interval from 8–${before} to 8–${after} without losing a paid tick`, () => {
            const record = { ranges: [7, 12], edit: { id: "Bero", from: 8, to: before }, paidThrough: 8 };
            const correction = { editId: "Bero", editedTick: after };

            expect(shouldReconcileTurn(tickState(record), 7, 7, correction)).to.be.true;
            const changed = turnTickChange(record, 7, 7, correction);

            expect(changed).to.deep.include({ edit: { ...record.edit, to: after }, paidThrough: 8 });
            expect(tickState(changed ?? null).ranges).to.deep.equal(after === 10 ? [7, 8, 10, 12] : [7, 8]);
        });
    }

    it("retires only the ticks crossed in either direction without recording time", () => {
        const record = [0, 3, 5, 9, 11, 15];
        const remaining = unrecordedTurnChange(record, 13, 7);

        expect(remaining).to.deep.equal([0, 3, 5, 7, 13, 15]);
        expect(defeatTimeDelta(remaining ?? null, 7, 13, CombatPauseType.wait)).to.equal(0);
        expect(defeatTimeDelta(remaining ?? null, 7, 5, CombatPauseType.wait)).to.equal(-1);
        expect(unrecordedTurnChange(record, 7, 13)).to.deep.equal(remaining);
    });

    for (const to of [10, 12]) {
        it(`keeps an edit to tick ${to} reversible when another combatant briefly leads before it`, () => {
            const ranges = [7, 12];
            const edit = { id: "Bero", from: 8, to };

            const lead = turnTickChange({ ranges, edit }, to, 7, { editId: "Ayla" });

            expect(lead).to.deep.include({ ranges, edit, paidThrough: 8 });
            expect(shouldReconcileTurn(tickState(lead ?? null), 7, to)).to.be.false;
            expect(turnTickChange(lead ?? null, to, 8, { editId: edit.id })).to.deep.equal(ranges);
            expect(turnTickChange(lead ?? null, 7, 7, { editId: edit.id })).to.deep.include({
                ranges,
                paidThrough: 8,
                edit: null,
            });
            expect(turnTickChange({ ranges, edit }, 9, 8, { editId: edit.id })).to.deep.equal(ranges);
            const played = applyStep(lead ?? null, { id: "Ayla", to: 8, delta: 0.5, defeated: false });
            expect(tickState(played).edit).to.be.null;
        });
    }

    it("undoes only the last combatant's free edit without filling an older gap", () => {
        const ranges = [7, 9, 10, 12];
        const options = { editId: "Bero" };
        const changed = turnTickChange(ranges, 8, 11, options);
        if (!changed) throw new Error("Missing initiative edit");
        expect(tickState(changed).ranges).to.deep.equal([7, 8, 11, 12]);
        expect(turnTickChange(changed, 11, 8, options)).to.deep.equal(ranges);
        expect(turnTickChange(changed, 11, 8, { editId: "Ayla" })).to.deep.equal([7, 8, 11, 12]);
    });

    it("restores the paid endpoint and earlier gaps when undoing an edit across a free rewind", () => {
        const ranges = [7, 9, 10, 12];
        const options = { editId: "Bero" };
        const changed = turnTickChange({ ranges, paidThrough: 8 }, 7, 11, options);
        if (!changed) throw new Error("Missing initiative edit");
        expect(tickState(changed).ranges).to.deep.equal([7, 8, 11, 12]);

        const undone = turnTickChange(changed, 11, 7, options);

        expect(undone).to.deep.include({ ranges, paidThrough: 8 });
    });

    it("ignores an invalid saved edit without rounding the recorded intervals", () => {
        const ranges = [-3, 0, 7, 12];
        const edit = { id: "Bero", from: 7.5, to: 11 };
        expect(tickState({ ranges, edit }).ranges).to.equal(ranges);
    });

    it("allows an immediate correction at the previous endpoint without charging skipped ticks", () => {
        const corrected = recordedTickRange([7, 8, 10, 12], 12, 10, false);
        expect(defeatTimeDelta(corrected, 10, 12, CombatPauseType.wait)).to.equal(1);
        expect(defeatTimeDelta(corrected, 8, 10, CombatPauseType.wait)).to.equal(0);
    });

    it("keeps the open interval when a step within it is undone", () => {
        const range = [7, 12] as const;
        const advanced = recordedTickRange(range, 8, 9, false);
        expect(recordedTickRange(advanced, 9, 8, false)).to.equal(range);
        expect(recordedTickRange(range, 9, 8, true)).to.equal(range);
    });

    it("keeps the paid endpoint on a corrected step and releases it on catching up", () => {
        const range = [7, 25] as const;
        expect(roundTickChange({ ranges: range, paidThrough: 25 }, { to: 21, delta: 0.5, defeated: true })).to.be
            .undefined;
        expect(roundTickChange({ ranges: range, paidThrough: 25 }, { to: 20, delta: -0.5, defeated: true })).to.be
            .undefined;
        expect(roundTickChange({ ranges: range, paidThrough: 25 }, { to: 25, delta: 2.5, defeated: true })).to.equal(
            range
        );
    });

    it("distinguishes a free reroll from a step with the clock paused", () => {
        const range = [7, 25] as const;
        const step = { to: 23, delta: 0, defeated: true };
        expect(roundTickChange(range, { ...step, rerollFrom: 20 })).to.deep.equal([7, 20, 23, 25]);
        expect(roundTickChange(range, step)).to.be.null;
    });

    it("shortens the recorded interval when the GM corrects an initiative", () => {
        expect(recordedTickRange([7, 12], 12, 10, true)).to.deep.equal([7, 10]);
        expect(recordedTickRange([7, 12], 12, 6, true)).to.be.null;
    });

    it("limits both directions to ticks that were actually counted", () => {
        expect(defeatTimeDelta([8, 13], 13, 7, CombatPauseType.wait)).to.equal(-2.5);
        expect(defeatTimeDelta([8, 13], 7, 15, CombatPauseType.wait)).to.equal(2.5);
        expect(defeatTimeDelta(null, 12, 8, CombatPauseType.wait)).to.equal(0);
        expect(defeatTimeDelta([7, 12], 8, CombatPauseType.wait, CombatPauseType.wait)).to.equal(0);
    });
});
