import { describe, beforeEach, afterEach } from "mocha";
import { expect } from "chai";
import sinon, { SinonSandbox } from "sinon";
import SplittermondActor from "module/actor/actor";
import { modifyEvaluation } from "module/check/modifyEvaluation";
import ModifierManager from "module/actor/modifiers/modifier-manager";
import { CharacterDataModel } from "module/actor/dataModel/CharacterDataModel";
import { NpcDataModel } from "module/actor/dataModel/NpcDataModel";
import { of } from "module/modifiers/expressions/scalar";

type ModifyEvaluationInput = Parameters<typeof modifyEvaluation>[0];

function baseCheckReport(overrides: Partial<ModifyEvaluationInput> = {}): ModifyEvaluationInput {
    return {
        difficulty: 15,
        rollType: "standard",
        succeeded: true,
        isFumble: false,
        isCrit: false,
        degreeOfSuccess: { fromRoll: 3, modification: 0, limitedTo: 999 },
        degreeOfSuccessMessage: "",
        roll: { total: 18, dice: [{ total: 9 }], getTooltip: () => Promise.resolve("") },
        skill: "acrobatics",
        type: "skill",
        ...overrides,
    };
}

function setUpActor(sandbox: SinonSandbox, type: "character" | "npc", skillPoints: number) {
    const actor = sandbox.createStubInstance(SplittermondActor);
    Object.defineProperty(actor, "type", { value: type, enumerable: true, writable: false });
    Object.defineProperty(actor, "modifier", {
        value: new ModifierManager(),
        enumerable: true,
        writable: false,
    });
    const systemStub =
        type === "character"
            ? sandbox.createStubInstance(CharacterDataModel)
            : sandbox.createStubInstance(NpcDataModel);
    systemStub.updateSource.callThrough();
    systemStub.updateSource({ skills: { acrobatics: { points: skillPoints, value: 0 } } });
    actor.system = systemStub;
    return actor;
}

describe("modifyEvaluation", () => {
    let sandbox: SinonSandbox;

    beforeEach(() => {
        sandbox = sinon.createSandbox();
    });
    afterEach(() => sandbox.restore());

    describe("limitUnfamiliarSkillSuccessForPlayers", () => {
        it("clamps positive roll degrees of success to zero for a character with no skill points", async () => {
            const actor = setUpActor(sandbox, "character", 0);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: 4, modification: 0, limitedTo: 999 } });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.degreeOfSuccess.fromRoll).to.equal(0);
        });

        it("leaves negative roll degrees of success unchanged for a character with no skill points", async () => {
            const actor = setUpActor(sandbox, "character", 0);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: -3, modification: 0, limitedTo: 999 } });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.degreeOfSuccess.fromRoll).to.equal(-3);
        });

        it("does not clamp roll degrees of success for a character with skill points", async () => {
            const actor = setUpActor(sandbox, "character", 5);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: 4, modification: 0, limitedTo: 999 } });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.degreeOfSuccess.fromRoll).to.equal(4);
        });

        it("does not clamp roll degrees of success for an npc with no skill points", async () => {
            const actor = setUpActor(sandbox, "npc", 0);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: 4, modification: 0, limitedTo: 999 } });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.degreeOfSuccess.fromRoll).to.equal(4);
        });

        it("does not clamp roll degrees of success for an npc with skill points", async () => {
            const actor = setUpActor(sandbox, "npc", 5);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: 4, modification: 0, limitedTo: 999 } });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.degreeOfSuccess.fromRoll).to.equal(4);
        });

        it("clamps to zero even when the roll degrees of success are very high", async () => {
            const actor = setUpActor(sandbox, "character", 0);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: 12, modification: 0, limitedTo: 999 } });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.degreeOfSuccess.fromRoll).to.equal(0);
        });
    });

    describe("passthrough and modification", () => {
        it("preserves the checkReport fields other than degreeOfSuccess", async () => {
            const actor = setUpActor(sandbox, "character", 5);
            const checkReport = baseCheckReport({
                difficulty: 20,
                succeeded: true,
                isFumble: false,
                isCrit: true,
                degreeOfSuccessMessage: "message",
            });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.difficulty).to.equal(20);
            expect(result.succeeded).to.be.true;
            expect(result.isFumble).to.be.false;
            expect(result.isCrit).to.be.true;
            expect(result.degreeOfSuccessMessage).to.equal("message");
        });

        it("keeps the modification at zero when no check.result modifiers are registered", async () => {
            const actor = setUpActor(sandbox, "character", 5);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: 3, modification: 0, limitedTo: 999 } });

            const result = await modifyEvaluation(checkReport, actor);

            expect(result.degreeOfSuccess.modification).to.equal(0);
        });

        it("does not mutate the input checkReport", async () => {
            const actor = setUpActor(sandbox, "character", 0);
            const checkReport = baseCheckReport({ degreeOfSuccess: { fromRoll: 4, modification: 0, limitedTo: 999 } });

            await modifyEvaluation(checkReport, actor);

            expect(checkReport.degreeOfSuccess.fromRoll).to.equal(4);
        });
    });

    describe("spell type filters", () => {
        it("adds a matching bonus once for a spell with multiple types alongside unrestricted bonuses", async () => {
            const actor = setUpActor(sandbox, "character", 5);
            actor.modifier.add(
                "check.result",
                { name: "Check bonus", type: "innate", category: "success", spellType: "schaden" },
                of(1),
                false
            );
            actor.modifier.add(
                "check.result",
                { name: "Check bonus", type: "innate", category: "success" },
                of(2),
                false
            );
            const report = baseCheckReport({ type: "spell", spellTypeList: ["Feuer", " ScHaDeN ", "Schaden"] });

            const result = await modifyEvaluation(report, actor);

            expect(result.degreeOfSuccess.modification).to.equal(3);
        });

        for (const spellType of ["Heilung", "Schadensverstärkung"]) {
            it(`excludes the Schaden bonus for ${spellType} while retaining unrestricted bonuses`, async () => {
                const actor = setUpActor(sandbox, "character", 5);
                actor.modifier.add(
                    "check.result",
                    { name: "Check bonus", type: "innate", category: "success", spellType: "schaden" },
                    of(1),
                    false
                );
                actor.modifier.add(
                    "check.result",
                    { name: "Check bonus", type: "innate", category: "success" },
                    of(2),
                    false
                );
                const report = baseCheckReport({ type: "spell", spellTypeList: [spellType] });

                const result = await modifyEvaluation(report, actor);

                expect(result.degreeOfSuccess.modification).to.equal(2);
            });
        }

        it("excludes a success bonus when a spell of the matching type fails", async () => {
            const actor = setUpActor(sandbox, "character", 5);
            actor.modifier.add(
                "check.result",
                { name: "Check bonus", type: "innate", category: "success", spellType: "schaden" },
                of(1),
                false
            );
            const report = baseCheckReport({
                type: "spell",
                spellTypeList: ["Schaden"],
                difficulty: 21,
                succeeded: false,
                degreeOfSuccess: { fromRoll: -1, modification: 0, limitedTo: 999 },
            });

            const result = await modifyEvaluation(report, actor);

            expect(result.degreeOfSuccess.modification).to.equal(0);
        });

        for (const spellTypeList of [undefined, []]) {
            it(`excludes filtered bonuses when a spell has ${spellTypeList ? "an empty type list" : "no type context"}`, async () => {
                const actor = setUpActor(sandbox, "character", 5);
                actor.modifier.add(
                    "check.result",
                    { name: "Check bonus", type: "innate", category: "success", spellType: "schaden" },
                    of(1),
                    false
                );
                const report = baseCheckReport({ type: "spell", spellTypeList });

                const result = await modifyEvaluation(report, actor);

                expect(result.degreeOfSuccess.modification).to.equal(0);
            });
        }

        for (const type of ["skill", "attack", "defense"] as const) {
            it(`excludes spell type bonuses from ${type} checks even if spell types are supplied`, async () => {
                const actor = setUpActor(sandbox, "character", 5);
                actor.modifier.add(
                    "check.result",
                    { name: "Check bonus", type: "innate", category: "success", spellType: "schaden" },
                    of(1),
                    false
                );
                const report = baseCheckReport({ type, spellTypeList: ["Schaden"] });

                const result = await modifyEvaluation(report, actor);

                expect(result.degreeOfSuccess.modification).to.equal(0);
            });
        }

        it("still requires the configured category, skill and check type when the spell type matches", async () => {
            const actor = setUpActor(sandbox, "character", 5);
            actor.modifier.add(
                "check.result",
                { name: "Check bonus", type: "innate", category: "failure", spellType: "schaden" },
                of(1),
                false
            );
            actor.modifier.add(
                "check.result",
                { name: "Check bonus", type: "innate", category: "success", skill: "healmagic", spellType: "schaden" },
                of(2),
                false
            );
            actor.modifier.add(
                "check.result",
                { name: "Check bonus", type: "innate", category: "success", checkType: "attack", spellType: "schaden" },
                of(4),
                false
            );
            const report = baseCheckReport({ type: "spell", spellTypeList: ["Schaden"] });

            const result = await modifyEvaluation(report, actor);

            expect(result.degreeOfSuccess.modification).to.equal(0);
        });
    });
});
