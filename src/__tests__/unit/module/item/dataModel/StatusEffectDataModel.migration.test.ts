import { expect } from "chai";
import {
    from14_2_6_migrateCombatEvent,
    from14_3_1_normalizeStatusEffectLevel,
    from14_3_1_normalizeStatusEffectInterval,
} from "module/item/dataModel/migrations";
import { StatusEffectDataModel } from "module/item/dataModel/StatusEffectDataModel";

describe("StatusEffect level schema", () => {
    it("requires a non-null level with an initial value of 1", () => {
        expect(StatusEffectDataModel.defineSchema().level).to.have.property("options").that.includes({
            required: true,
            nullable: false,
            initial: 1,
        });
    });
});

describe("StatusEffect level migration (from 14.3.1)", () => {
    it("migrates an explicit null level to 1", () => {
        expect(from14_3_1_normalizeStatusEffectLevel({ level: null })).to.deep.equal({ level: 1 });
    });

    it("keeps only whole, non-negative levels on older conditions", () => {
        expect(from14_3_1_normalizeStatusEffectLevel({ level: -1 })).to.deep.equal({ level: 0 });
        expect(from14_3_1_normalizeStatusEffectLevel({ level: "2.5" })).to.deep.equal({ level: 2 });
    });

    [0, 1, 2].forEach((level) => {
        it(`preserves level ${level}`, () => {
            expect(from14_3_1_normalizeStatusEffectLevel({ level })).to.deep.equal({ level });
        });
    });

    it("does not inject level into a partial update that omits it", () => {
        const source = { description: "Updated description" };

        expect(from14_3_1_normalizeStatusEffectLevel(source)).to.deep.equal({ description: "Updated description" });
    });

    it("leaves an undefined level for schema defaulting", () => {
        expect(from14_3_1_normalizeStatusEffectLevel({ level: undefined })).to.deep.equal({ level: undefined });
    });
});

describe("StatusEffect interval migration (from 14.3.1)", () => {
    for (const [interval, expected] of [
        [0, null],
        [null, null],
        ["0.25", 1],
        [1, 1],
        [1.5, 1.5],
    ] as const) {
        it(`migrates interval ${interval} to ${expected}`, () => {
            const source = { combatEvent: { interval, repeats: 4 } };
            expect(from14_3_1_normalizeStatusEffectInterval(source)).to.deep.equal({
                combatEvent: { interval: expected, repeats: 4 },
            });
        });
    }

    it("leaves partial updates without an interval alone", () => {
        expect(from14_3_1_normalizeStatusEffectInterval({ level: 2 })).to.deep.equal({ level: 2 });
        expect(from14_3_1_normalizeStatusEffectInterval({ combatEvent: { repeats: -1 } })).to.deep.equal({
            combatEvent: { repeats: -1 },
        });
    });
});

describe("StatusEffect combatEvent migration (from 14.2.6)", () => {
    it("moves legacy timing fields into a combatEvent group without injecting defaults", () => {
        const source = { startTick: 5, interval: 3, times: 2, modifier: "x", level: 1 };

        const result = from14_2_6_migrateCombatEvent({ ...source }) as Record<string, unknown>;

        expect(result).to.deep.equal({
            combatEvent: { startTick: 5, interval: 3, repeats: 2 },
            modifier: "x",
            level: 1,
        });
    });

    it("migrates when only some legacy timing fields are set, preserving nulls", () => {
        const source = { startTick: null, interval: 5, times: null, modifier: "x" };

        const result = from14_2_6_migrateCombatEvent({ ...source }) as Record<string, unknown>;

        expect(result).to.deep.equal({
            combatEvent: { startTick: null, interval: 5, repeats: null },
            modifier: "x",
        });
    });

    it("migrates a zero value interval to null", () => {
        const result = from14_2_6_migrateCombatEvent({ interval: 0 }) as Record<string, unknown>;

        expect(result).to.deep.equal({ combatEvent: { interval: null } });
        expect(Object.keys(result.combatEvent as object)).to.deep.equal(["interval"]);
    });

    it("migrates a single legacy timing field without wiping other combatEvent members", () => {
        const result = from14_2_6_migrateCombatEvent({ interval: 5 }) as Record<string, unknown>;

        expect(result).to.deep.equal({ combatEvent: { interval: 5 } });
        expect(Object.keys(result.combatEvent as object)).to.deep.equal(["interval"]);
    });

    it("is idempotent when run on already-migrated data", () => {
        const source = {
            combatEvent: {
                startTick: 5,
                interval: 3,
                repeats: 2,
                macroRef: { name: null, uuid: null },
                postDescription: true,
            },
            modifier: "x",
            level: 1,
        };

        const result = from14_2_6_migrateCombatEvent({ ...source }) as Record<string, unknown>;

        expect(result).to.deep.equal(source);
    });

    it("does not inject combatEvent for a partial delta omitting all timing fields", () => {
        const result = from14_2_6_migrateCombatEvent({ modifier: "x" }) as Record<string, unknown>;

        expect(result).to.deep.equal({ modifier: "x" });
        expect("combatEvent" in result).to.be.false;
    });

    it("declares combatEvent schema defaults (postDescription true, macroRef nulls)", () => {
        const schema = StatusEffectDataModel.defineSchema() as unknown as {
            combatEvent: {
                schema: {
                    postDescription: { options: unknown };
                    macroRef: {
                        schema: {
                            name: { options: unknown };
                            uuid: { options: unknown };
                        };
                    };
                };
            };
        };
        const combatEvent = schema.combatEvent;

        expect(combatEvent.schema.postDescription.options).to.deep.equal({
            required: true,
            nullable: false,
            initial: true,
        });
        expect(combatEvent.schema.macroRef.schema.name.options).to.deep.equal({
            required: true,
            nullable: true,
            initial: null,
        });
        expect(combatEvent.schema.macroRef.schema.uuid.options).to.deep.equal({
            required: true,
            nullable: true,
            initial: null,
        });
    });
});
