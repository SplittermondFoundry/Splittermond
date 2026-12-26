import { describe, it } from "mocha";
import { expect } from "chai";
import { statusEventSchedule } from "module/combat/statusEventSchedule";

describe("Status events on the world clock", () => {
    const schedule = { start: 100.5, seconds: 30, interval: 15, repeats: 4 };

    it("includes the current boundary and excludes the previous one", () => {
        expect(statusEventSchedule(schedule, 108, 115.5)).to.include({ first: 2, last: 2 });
        expect(statusEventSchedule(schedule, 107.5, 108)).to.include({ first: 1, last: 1 });
    });

    it("limits large time jumps to the configured repeats and the effect duration", () => {
        expect(statusEventSchedule(schedule, -10, 100000)).to.include({ first: 1, last: 4 });
        expect(statusEventSchedule({ ...schedule, seconds: 29.5 }, 0, 100000)?.last).to.equal(3);
        expect(statusEventSchedule({ ...schedule, repeats: 1 }, 0, 100000)?.last).to.equal(1);
    });

    it("counts the last decimal interval exactly once at the duration boundary", () => {
        const timer = { start: 100, seconds: 16.5, interval: 2.2, repeats: 15 };
        expect(statusEventSchedule(timer, 116, 116.5)).to.include({ first: 15, last: 15, times: 15 });
        expect(statusEventSchedule(timer, 116.5, 117)?.first).to.equal(16);
        expect(statusEventSchedule({ ...timer, seconds: 16.49999 }, 100, 117)?.times).to.equal(14);
    });

    it("has no pending triggers when rewinding or synchronizing the same instant", () => {
        for (const now of [100, 120]) {
            const range = statusEventSchedule(schedule, 120, now)!;
            expect(range.first).to.be.greaterThan(range.last);
        }
    });

    it("keeps an unlimited event running past 90 occurrences without announcing an expiry", () => {
        const timer = { start: 0, seconds: Infinity, interval: 15, repeats: -1 };
        expect(statusEventSchedule(timer, 675, 682.5)).to.include({ first: 91, last: 91, endsAtExpiry: false });
    });

    it("still respects a timed effect's duration when the repeat count is unlimited", () => {
        expect(statusEventSchedule({ ...schedule, repeats: -1 }, 100, 500)).to.include({
            last: 4,
            times: 4,
            endsAtExpiry: true,
        });
    });

    it("does not create events for an empty or invalid interval or zero repetitions", () => {
        for (const interval of [null, 0, -1, Infinity]) {
            expect(statusEventSchedule({ ...schedule, interval }, 100, 101)).to.equal(null);
        }
        expect(statusEventSchedule({ ...schedule, repeats: 0 }, 100, 110)).to.equal(null);
    });
});
