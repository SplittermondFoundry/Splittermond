import sinon, { SinonSandbox } from "sinon";
import { createTestRoll, stubFoundryRoll, stubRollApi } from "__tests__/unit/RollMock";
import { expect } from "chai";
import { describe } from "mocha";
import SplittermondActor from "module/actor/actor";
import { CharacterDataModel } from "module/actor/dataModel/CharacterDataModel";
import ModifierManager from "module/actor/modifiers/modifier-manager";
import Skill from "module/actor/skill";
import { foundryApi } from "module/api/foundryApi";
import { ChatMessage } from "module/api/ChatMessage";
import { Dice } from "module/check/dice";
import { Chat } from "module/util/chat";
import CheckDialog from "module/apps/dialog/check-dialog";
import type { IModifier } from "module/modifiers";
import { evaluate, isGreaterZero, isLessThanZero, of, times } from "module/modifiers/expressions/scalar";

type SkillCheckReport = Exclude<Awaited<ReturnType<Skill["roll"]>>, false | typeof ChatMessage>;
describe("Skill", () => {
    let sandbox: SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => key);
        sandbox.stub(foundryApi, "currentUser").get(() => ({
            targets: new Set(),
        }));
        stubRollApi(sandbox);
    });

    afterEach(() => sandbox.restore());

    it("offers a numeric difficulty of zero in the skill dialog", async () => {
        const skill = Skill.initialize(setUpActor(sandbox), "arcanelore");
        sandbox.stub(foundryApi, "settings").get(() => ({ get: () => "public" }));
        sandbox.stub(foundryApi, "rollModes").get(() => ({}));
        const dialog = sandbox.stub(CheckDialog, "create").resolves(null);

        await skill.roll({ difficulty: 0 });

        expect(dialog.firstCall.args[0].difficulty).to.equal(0);
    });

    it("succeeds against zero without a dialog even when the roll is below the default difficulty", async () => {
        const skill = Skill.initialize(setUpActor(sandbox), "arcanelore");
        stubFoundryRoll(createTestRoll("2d10", [4, 5]), sandbox);
        const chat = sandbox.stub(Chat, "prepareCheckMessageData").resolves({});
        sandbox.stub(foundryApi, "createChatMessage").resolves();

        await skill.roll({ difficulty: 0, askUser: false });

        expect(chat.firstCall.args[3]).to.include({ difficulty: 0, succeeded: true });
    });

    it("should allow overwriting options with the check dialog", async () => {
        const actor = setUpActor(sandbox);
        const underTest = Skill.initialize(actor, "Testskill");

        const customOptions = {
            type: "skill",
            difficulty: 20,
            modifier: 1,
            askUser: true,
        } as const;
        const checkDialogStub = sandbox.stub(CheckDialog, "create").resolves({
            difficulty: "25", // changed from 20 to 25
            maneuvers: [],
            modifierElements: [{ value: of(3), description: "modifier" }],
            messageMode: "gm", // changed from public to gm
            rollType: "risk", // changed from standard to risk
        });
        sandbox.stub(foundryApi, "settings").get(() => ({
            get: () => "public",
        }));
        sandbox.stub(foundryApi, "rollModes").get(() => ({}));

        const roll = {
            dice: [],
            total: 26,
            getTooltip: () => "",
        };
        const diceCheckStub = sandbox.stub(Dice, "check").returns({
            difficulty: 25,
            succeeded: true,
            isFumble: false,
            isCrit: false,
            degreeOfSuccess: { fromRoll: 0, modification: 0 },
            degreeOfSuccessMessage: "(Knapp) gelungen",
            roll,
        });
        const chatPrepareStub = sandbox.stub(Chat, "prepareCheckMessageData").resolves();
        const createMessageStub = sandbox.stub(foundryApi, "createChatMessage").resolves();

        await underTest.roll(customOptions);

        expect(checkDialogStub.calledOnce).to.be.true;
        expect(diceCheckStub.calledOnce).to.be.true;
        expect(chatPrepareStub.calledOnce).to.be.true;
        expect(chatPrepareStub.firstCall.args[0]).to.equal(actor);
        expect(chatPrepareStub.firstCall.args[1]).to.equal("gm");
        expect(chatPrepareStub.firstCall.args[2]).to.equal(roll);
        expect(chatPrepareStub.firstCall.args[3]).to.be.an("object");
        expect(chatPrepareStub.firstCall.args[3]).to.deep.include({
            availableSplinterpoints: 0,
            degreeOfSuccess: { fromRoll: 0, modification: 0 },
            difficulty: 25,
            hideDifficulty: false,
            isCrit: false,
            isFumble: false,
            maneuvers: [],
            modifierElements: [
                {
                    value: "3",
                    description: "modifier",
                    isMalus: false,
                },
            ],
            rollType: "risk",
            skill: "testskill",
            skillAttributes: {},
            skillPoints: 0,
            skillValue: 0,
            succeeded: true,
            type: "skill",
        });
        expect(createMessageStub.calledOnce).to.be.true;
    });

    it("should use the passed options if askUser is false", async () => {
        const actor = setUpActor(sandbox);
        const underTest = Skill.initialize(actor, "Testskill");

        const roll = {
            dice: [],
            total: 26,
            getTooltip: () => "",
        };
        const diceCheckStub = sandbox.stub(Dice, "check").returns({
            difficulty: 20,
            succeeded: true,
            isFumble: false,
            isCrit: false,
            degreeOfSuccess: { fromRoll: 3, modification: 0 },
            degreeOfSuccessMessage: "(Gut) gelungen",
            roll,
        });
        const chatPrepareStub = sandbox.stub(Chat, "prepareCheckMessageData").resolves();
        const createMessageStub = sandbox.stub(foundryApi, "createChatMessage").resolves();

        const customOptions = {
            type: "skill",
            difficulty: 20,
            modifier: 1,
            askUser: false,
        } as const;

        await underTest.roll(customOptions);

        expect(diceCheckStub.calledOnce).to.be.true;
        expect(chatPrepareStub.calledOnce).to.be.true;
        expect(chatPrepareStub.firstCall.args[0]).to.equal(actor);
        expect(chatPrepareStub.firstCall.args[1]).to.equal("public");
        expect(chatPrepareStub.firstCall.args[2]).to.equal(roll);
        expect(chatPrepareStub.firstCall.args[3]).to.be.an("object");
        expect(chatPrepareStub.firstCall.args[3]).to.deep.include({
            availableSplinterpoints: 0,
            degreeOfSuccess: { fromRoll: 3, modification: 0 },
            difficulty: 20,
            hideDifficulty: false,
            isCrit: false,
            isFumble: false,
            maneuvers: [],
            modifierElements: [
                {
                    value: "1",
                    description: "splittermond.modifier",
                    isMalus: false,
                },
            ],
            rollType: "standard",
            skill: "testskill",
            skillAttributes: {},
            skillPoints: 0,
            skillValue: 0,
            succeeded: true,
            type: "skill",
        });
        expect(createMessageStub.calledOnce).to.be.true;
    });

    it("should use default options if askUser is false and no other options were passed", async () => {
        const actor = setUpActor(sandbox);
        const underTest = Skill.initialize(actor, "Testskill");

        const roll = {
            dice: [],
            total: 26,
            getTooltip: () => "",
        };
        const diceCheckStub = sandbox.stub(Dice, "check").returns({
            difficulty: 15,
            succeeded: true,
            isFumble: false,
            isCrit: false,
            degreeOfSuccess: { fromRoll: 3, modification: 0 },
            degreeOfSuccessMessage: "(Gut) gelungen",
            roll,
        });
        const chatPrepareStub = sandbox.stub(Chat, "prepareCheckMessageData").resolves();
        const createMessageStub = sandbox.stub(foundryApi, "createChatMessage").resolves();

        const customOptions = {
            askUser: false,
        };

        await underTest.roll(customOptions);

        expect(diceCheckStub.calledOnce).to.be.true;
        expect(diceCheckStub.firstCall.args[1]).to.equal(15);
        expect(chatPrepareStub.calledOnce).to.be.true;
        expect(chatPrepareStub.firstCall.args[0]).to.equal(actor);
        expect(chatPrepareStub.firstCall.args[1]).to.equal("public");
        expect(chatPrepareStub.firstCall.args[2]).to.equal(roll);
        expect(chatPrepareStub.firstCall.args[3]).to.be.an("object");
        expect(chatPrepareStub.firstCall.args[3]).to.deep.include({
            availableSplinterpoints: 0,
            degreeOfSuccess: { fromRoll: 3, modification: 0 },
            difficulty: 15,
            hideDifficulty: false,
            isCrit: false,
            isFumble: false,
            maneuvers: [],
            modifierElements: [],
            rollType: "standard",
            skill: "testskill",
            skillAttributes: {},
            skillPoints: 0,
            skillValue: 0,
            succeeded: true,
            type: "skill",
        });
        expect(createMessageStub.calledOnce).to.be.true;
    });

    describe("roll modification", () => {
        beforeEach(() => {
            sandbox.stub(foundryApi, "createChatMessage");
            sandbox.stub(foundryApi, "chatMessageStyles").get(() => ({ OTHER: 0 }));
            sandbox.define(
                ChatMessage,
                "applyMode",
                sandbox
                    .stub<Parameters<typeof ChatMessage.applyMode>, ReturnType<typeof ChatMessage.applyMode>>()
                    .callsFake((data) => data)
            );
        });
        it("should apply roll modifiers", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({ groupId: "check.result", attributes: { category: "success" } });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [2, 3], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 15,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(0);
            expect(result.report.degreeOfSuccess.modification).to.equal(await evaluate(mod.value));
        });

        it("should apply success roll modifiers to outstanding rolls", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({ groupId: "check.result", attributes: { category: "success" } });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [10, 10], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 15,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(8);
            expect(result.report.degreeOfSuccess.modification).to.equal(await evaluate(mod.value));
        });

        it("should apply failure roll modifiers to devastating rolls", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({ groupId: "check.result", attributes: { category: "failure" } });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [1, 1], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 30,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(-9); //malus by Fumble
            expect(result.report.degreeOfSuccess.modification).to.equal(await evaluate(mod.value));
        });

        it("should ignore modifiers for wrong category", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({ groupId: "check.result", attributes: { category: "nearmiss" } });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [2, 3], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 15,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(0);
            expect(result.report.degreeOfSuccess.modification).to.equal(0);
        });

        it("should filter modifiers by skill", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({
                groupId: "check.result",
                attributes: { category: "success", skill: "acrobatics" },
            });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [2, 3], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 15,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(0);
            expect(result.report.degreeOfSuccess.modification).to.equal(await evaluate(mod.value));
        });

        it("should ignore modifiers for wrong skill", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({
                groupId: "check.result",
                attributes: { category: "success", skill: "melee" },
            });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [2, 3], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 15,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(0);
            expect(result.report.degreeOfSuccess.modification).to.equal(0);
        });

        it("should apply check type filter", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({
                groupId: "check.result",
                attributes: { category: "success", checkType: "attack" },
            });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [2, 3], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 15,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(0);
            expect(result.report.degreeOfSuccess.modification).to.equal(await evaluate(mod.value));
        });

        it("should ignore wrong check type filter", async () => {
            const actor = setUpActor(sandbox);
            const mod = getModifier({
                groupId: "check.result",
                attributes: { category: "success", checkType: "defense" },
            });
            actor.system.updateSource({
                attributes: { strength: { initial: 2 }, agility: { initial: 3 } },
                skills: { acrobatics: { value: 10, points: 5 } },
            });
            actor.modifier.addModifier(mod);
            stubFoundryRoll(createTestRoll("2d10", [2, 3], actor.system.skills.acrobatics.value));

            const result = (await Skill.initialize(actor, "acrobatics").roll({
                type: "attack",
                askUser: false,
                difficulty: 15,
            })) as SkillCheckReport;

            expect(result.report.degreeOfSuccess.fromRoll).to.equal(0);
            expect(result.report.degreeOfSuccess.modification).to.equal(0);
        });
    });

    describe("check.require preset roll type", () => {
        it("should resolve the preset roll type from a check.require modifier and override the programmatic one with a console warning", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safety", name: "test", type: "innate" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");

            const warnStub = sandbox.stub(console, "warn");
            const warnUserStub = sandbox.stub(foundryApi, "warnUser");

            const checkData = await underTest.finalizeCheckInputData(
                [],
                undefined,
                undefined,
                undefined,
                undefined,
                "standard",
                "skill",
                false
            );

            expect(checkData).to.not.be.null;
            expect(checkData!.rollType).to.equal("safety");
            expect(warnStub.calledOnce).to.be.true;
            expect(warnStub.firstCall.args[0]).to.include("check.require modifier overrode programmatic rollType");
            expect(warnUserStub.called).to.be.false;
        });

        it("should pass the programmatic roll type through when no check.require modifier matches", async () => {
            const actor = setUpActor(sandbox);
            const underTest = Skill.initialize(actor, "Testskill");

            const warnStub = sandbox.stub(console, "warn");
            const warnUserStub = sandbox.stub(foundryApi, "warnUser");

            const checkData = await underTest.finalizeCheckInputData(
                [],
                undefined,
                undefined,
                undefined,
                undefined,
                "risk",
                "skill",
                false
            );

            expect(checkData).to.not.be.null;
            expect(checkData!.rollType).to.equal("risk");
            expect(warnStub.called).to.be.false;
            expect(warnUserStub.called).to.be.false;
        });

        it("should map a grandmaster base-type preset to its grandmaster variant", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safety", name: "test", type: "innate" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");
            sandbox.stub(underTest, "isGrandmaster").get(() => true);

            const roll = {
                dice: [],
                total: 26,
                getTooltip: () => "",
            };
            const diceCheckStub = sandbox.stub(Dice, "check").returns({
                difficulty: 15,
                succeeded: true,
                isFumble: false,
                isCrit: false,
                degreeOfSuccess: { fromRoll: 3, modification: 0 },
                degreeOfSuccessMessage: "(Gut) gelungen",
                roll,
            });
            sandbox.stub(Chat, "prepareCheckMessageData").resolves();
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            await underTest.roll({ askUser: false, type: "skill" });

            expect(diceCheckStub.firstCall.args[2]).to.equal("safetyGrandmaster");
        });

        it("should pass a grandmaster-code preset through unchanged", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safetyGrandmaster", name: "test", type: "innate" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");
            sandbox.stub(underTest, "isGrandmaster").get(() => true);

            const roll = {
                dice: [],
                total: 26,
                getTooltip: () => "",
            };
            const diceCheckStub = sandbox.stub(Dice, "check").returns({
                difficulty: 15,
                succeeded: true,
                isFumble: false,
                isCrit: false,
                degreeOfSuccess: { fromRoll: 3, modification: 0 },
                degreeOfSuccessMessage: "(Gut) gelungen",
                roll,
            });
            sandbox.stub(Chat, "prepareCheckMessageData").resolves();
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            await underTest.roll({ askUser: false, type: "skill" });

            expect(diceCheckStub.firstCall.args[2]).to.equal("safetyGrandmaster");
        });

        it("should warn the user and take the first roll type when two conflicting check.require modifiers match", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safety", name: "first", type: "innate" },
                })
            );
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "risk", name: "second", type: "innate" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");

            const warnUserStub = sandbox.stub(foundryApi, "warnUser");

            const checkData = await underTest.finalizeCheckInputData(
                [],
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                "skill",
                false
            );

            expect(checkData).to.not.be.null;
            expect(checkData!.rollType).to.equal("safety");
            expect(warnUserStub.calledOnce).to.be.true;
            expect(warnUserStub.firstCall.args[0]).to.equal("splittermond.check.require.conflict");
        });

        it("should flow the resolved preset roll type into the check dialog input when asking the user", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safety", name: "test", type: "innate" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");

            const checkDialogStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [],
                messageMode: "public",
                rollType: "safety",
            });
            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Dice, "check").returns({
                difficulty: 15,
                succeeded: true,
                isFumble: false,
                isCrit: false,
                degreeOfSuccess: { fromRoll: 0, modification: 0 },
                degreeOfSuccessMessage: "(Knapp) gelungen",
                roll: { dice: [], total: 26, getTooltip: () => "" },
            });
            sandbox.stub(Chat, "prepareCheckMessageData").resolves();
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            await underTest.roll({ askUser: true, type: "skill" });

            expect(checkDialogStub.calledOnce).to.be.true;
            const input = checkDialogStub.firstCall.args[0];
            expect(input.presetRollType).to.equal("safety");
        });

        it("should pass the grandmaster-code preset roll type through unchanged to the check dialog input", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safetyGrandmaster", name: "test", type: "innate" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");
            sandbox.stub(underTest, "isGrandmaster").get(() => true);

            const checkDialogStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [],
                messageMode: "public",
                rollType: "safetyGrandmaster",
            });
            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Dice, "check").returns({
                difficulty: 15,
                succeeded: true,
                isFumble: false,
                isCrit: false,
                degreeOfSuccess: { fromRoll: 0, modification: 0 },
                degreeOfSuccessMessage: "(Knapp) gelungen",
                roll: { dice: [], total: 26, getTooltip: () => "" },
            });
            sandbox.stub(Chat, "prepareCheckMessageData").resolves();
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            await underTest.roll({ askUser: true, type: "skill" });

            expect(checkDialogStub.calledOnce).to.be.true;
            const input = checkDialogStub.firstCall.args[0];
            expect(input.presetRollType).to.equal("safetyGrandmaster");
        });

        it("should leave presetRollType undefined in the check dialog input when no check.require modifier matches", async () => {
            const actor = setUpActor(sandbox);
            const underTest = Skill.initialize(actor, "Testskill");

            const checkDialogStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [],
                messageMode: "public",
                rollType: "standard",
            });
            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Dice, "check").returns({
                difficulty: 15,
                succeeded: true,
                isFumble: false,
                isCrit: false,
                degreeOfSuccess: { fromRoll: 0, modification: 0 },
                degreeOfSuccessMessage: "(Knapp) gelungen",
                roll: { dice: [], total: 26, getTooltip: () => "" },
            });
            sandbox.stub(Chat, "prepareCheckMessageData").resolves();
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            await underTest.roll({ askUser: true, type: "skill" });

            expect(checkDialogStub.calledOnce).to.be.true;
            const input = checkDialogStub.firstCall.args[0];
            expect(input.presetRollType).to.be.undefined;
        });

        it("should ignore a check.require modifier whose checkType attribute does not match the roll's check type", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safety", name: "attack-only", type: "innate", checkType: "attack" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");

            const warnStub = sandbox.stub(console, "warn");
            const warnUserStub = sandbox.stub(foundryApi, "warnUser");

            const checkData = await underTest.finalizeCheckInputData(
                [],
                undefined,
                undefined,
                undefined,
                undefined,
                "standard",
                "skill",
                false
            );

            expect(checkData).to.not.be.null;
            expect(checkData!.rollType).to.equal("standard");
            expect(warnStub.called).to.be.false;
            expect(warnUserStub.called).to.be.false;
        });

        it("should apply a check.require modifier whose checkType attribute matches the roll's check type", async () => {
            const actor = setUpActor(sandbox);
            actor.modifier.addModifier(
                getModifier({
                    groupId: "check.require",
                    attributes: { rollType: "safety", name: "skill-only", type: "innate", checkType: "skill" },
                })
            );
            const underTest = Skill.initialize(actor, "Testskill");

            const warnStub = sandbox.stub(console, "warn");

            const checkData = await underTest.finalizeCheckInputData(
                [],
                undefined,
                undefined,
                undefined,
                undefined,
                "standard",
                "skill",
                false
            );

            expect(checkData).to.not.be.null;
            expect(checkData!.rollType).to.equal("safety");
            expect(warnStub.calledOnce).to.be.true;
            expect(warnStub.firstCall.args[0]).to.include("check.require modifier overrode programmatic rollType");
        });
    });

    describe("selectable modifiers with emphasis", () => {
        it("should present selectable skill modifiers with emphasis in check dialog", async () => {
            const actor = setUpActor(sandbox);

            // Set up actor with perception skill
            actor.system.updateSource({
                attributes: { intuition: { initial: 3 }, mind: { initial: 2 } },
                skills: { perception: { value: 10, points: 5 } },
            });

            // Add a selectable modifier with emphasis for the specific skill
            const emphasisModifier = getModifier({
                groupId: "actor.skills",
                attributes: {
                    name: "Sichtprobe",
                    skill: "perception",
                    emphasis: "Sichtprobe",
                    type: null,
                },
                value: of(2),
                selectable: true,
            });
            actor.modifier.addModifier(emphasisModifier);

            // Stub settings and chat
            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Chat, "prepareCheckMessageData").resolves({});
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            // Create the skill and prepare the roll dialog
            const underTest = Skill.initialize(actor, "perception");

            // Call prepareRollDialog which should include the emphasis data
            const checkDialogCreateStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [{ value: of(2), description: "Sichtprobe" }],
                messageMode: "public",
                rollType: "standard",
            });

            await underTest.roll({
                askUser: true,
            });

            // Verify that CheckDialog.create was called with the emphasis data
            expect(checkDialogCreateStub.calledOnce).to.be.true;
            const dialogArgs = checkDialogCreateStub.firstCall.args[0];

            // Check that emphasis array is present and contains the selectable modifier
            expect(dialogArgs.emphasis).to.be.an("array");
            expect(dialogArgs.emphasis).to.have.lengthOf(1);
            expect(dialogArgs.emphasis[0]).to.deep.include({
                name: "Sichtprobe",
                label: "Sichtprobe + 2",
                value: "2",
                numericValue: of(2),
                active: false,
            });
        });

        it("should present multiple selectable modifiers with different emphasis values", async () => {
            const actor = setUpActor(sandbox);

            actor.system.updateSource({
                attributes: { intuition: { initial: 3 }, mind: { initial: 2 } },
                skills: { perception: { value: 10, points: 5 } },
            });

            // Add multiple selectable modifiers with different emphasis
            const visualModifier = getModifier({
                groupId: "perception",
                attributes: {
                    name: "Sichtprobe",
                    emphasis: "Sichtprobe",
                    type: null,
                },
                value: of(2),
                selectable: true,
            });

            const hearingModifier = getModifier({
                groupId: "actor.skills",
                attributes: {
                    name: "Gehörprobe",
                    skill: "perception",
                    emphasis: "Gehörprobe",
                    type: null,
                },
                value: of(3),
                selectable: true,
            });

            actor.modifier.addModifier(visualModifier);
            actor.modifier.addModifier(hearingModifier);

            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Chat, "prepareCheckMessageData").resolves({});
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            const underTest = Skill.initialize(actor, "perception");

            const checkDialogCreateStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [],
                messageMode: "public",
                rollType: "standard",
            });

            await underTest.roll({ askUser: true });

            expect(checkDialogCreateStub.calledOnce).to.be.true;
            const dialogArgs = checkDialogCreateStub.firstCall.args[0];

            expect(dialogArgs.emphasis).to.be.an("array");
            expect(dialogArgs.emphasis).to.have.lengthOf(2);

            // Check first emphasis (Sichtprobe)
            expect(dialogArgs.emphasis[0]).to.deep.include({
                name: "Sichtprobe",
                label: "Sichtprobe + 2",
                value: "2",
                numericValue: of(2),
                active: false,
            });

            // Check second emphasis (Gehörprobe)
            expect(dialogArgs.emphasis[1]).to.deep.include({
                name: "Gehörprobe",
                label: "Gehörprobe + 3",
                value: "3",
                numericValue: of(3),
                active: false,
            });
        });

        it("should mark pre-selected emphasis as active in check dialog", async () => {
            const actor = setUpActor(sandbox);

            actor.system.updateSource({
                attributes: { intuition: { initial: 3 }, mind: { initial: 2 } },
                skills: { perception: { value: 10, points: 5 } },
            });

            const emphasisModifier = getModifier({
                groupId: "actor.skills",
                attributes: {
                    name: "Sichtprobe",
                    skill: "perception",
                    emphasis: "Sichtprobe",
                    type: null,
                },
                value: of(2),
                selectable: true,
            });
            actor.modifier.addModifier(emphasisModifier);

            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Chat, "prepareCheckMessageData").resolves({});
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            const underTest = Skill.initialize(actor, "perception");

            const checkDialogCreateStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [{ value: of(2), description: "Sichtprobe" }],
                messageMode: "public",
                rollType: "standard",
            });

            // Pass pre-selected modifiers
            await underTest.roll({
                askUser: true,
                preSelectedModifier: ["Sichtprobe"],
            });

            expect(checkDialogCreateStub.calledOnce).to.be.true;
            const dialogArgs = checkDialogCreateStub.firstCall.args[0];

            expect(dialogArgs.emphasis).to.be.an("array");
            expect(dialogArgs.emphasis).to.have.lengthOf(1);
            expect(dialogArgs.emphasis[0]).to.deep.include({
                name: "Sichtprobe",
                label: "Sichtprobe + 2",
                value: "2",
                numericValue: of(2),
                active: true, // Should be marked as active
            });
        });

        it("should handle negative (malus) emphasis modifiers correctly", async () => {
            const actor = setUpActor(sandbox);

            actor.system.updateSource({
                attributes: { intuition: { initial: 3 }, mind: { initial: 2 } },
                skills: { perception: { value: 10, points: 5 } },
            });

            const malusModifier = getModifier({
                groupId: "actor.skills",
                attributes: {
                    name: "Schlechte Sicht",
                    skill: "perception",
                    emphasis: "Schlechte Sicht",
                    type: null,
                },
                value: of(-3),
                selectable: true,
            });
            actor.modifier.addModifier(malusModifier);

            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Chat, "prepareCheckMessageData").resolves({});
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            const underTest = Skill.initialize(actor, "perception");

            const checkDialogCreateStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [],
                messageMode: "public",
                rollType: "standard",
            });

            await underTest.roll({ askUser: true });

            expect(checkDialogCreateStub.calledOnce).to.be.true;
            const dialogArgs = checkDialogCreateStub.firstCall.args[0];

            expect(dialogArgs.emphasis).to.be.an("array");
            expect(dialogArgs.emphasis).to.have.lengthOf(1);
            expect(dialogArgs.emphasis[0]).to.deep.include({
                name: "Schlechte Sicht",
                label: "Schlechte Sicht - 3",
                value: "-3",
                numericValue: of(-3),
                active: false,
            });
        });

        it("should condense multiplied emphasis modifier values from status effects with levels", async () => {
            const actor = setUpActor(sandbox);

            actor.system.updateSource({
                attributes: { intuition: { initial: 3 }, mind: { initial: 2 } },
                skills: { perception: { value: 10, points: 5 } },
            });

            // Simulate a status effect at level 2 with a -3 modifier:
            // The multiplier (level=2) is applied via times(of(2), of(-3))
            const multipliedModifier = getModifier({
                groupId: "actor.skills",
                attributes: {
                    name: "test",
                    skill: "perception",
                    emphasis: "test",
                    type: null,
                },
                value: times(of(2), of(-3)),
                selectable: true,
            });
            actor.modifier.addModifier(multipliedModifier);

            sandbox.stub(foundryApi, "settings").get(() => ({
                get: () => "public",
            }));
            sandbox.stub(foundryApi, "rollModes").get(() => ({}));
            sandbox.stub(Chat, "prepareCheckMessageData").resolves({});
            sandbox.stub(foundryApi, "createChatMessage").resolves();

            const underTest = Skill.initialize(actor, "perception");

            const checkDialogCreateStub = sandbox.stub(CheckDialog, "create").resolves({
                difficulty: "15",
                maneuvers: [],
                modifierElements: [],
                messageMode: "public",
                rollType: "standard",
            });

            await underTest.roll({ askUser: true });

            expect(checkDialogCreateStub.calledOnce).to.be.true;
            const dialogArgs = checkDialogCreateStub.firstCall.args[0];

            expect(dialogArgs.emphasis).to.be.an("array");
            expect(dialogArgs.emphasis).to.have.lengthOf(1);
            // The value should be condensed to -6, not displayed as "2 × -3"
            expect(dialogArgs.emphasis[0]).to.deep.include({
                name: "test",
                label: "test - 6",
                value: "-6",
                numericValue: of(-6),
                active: false,
            });
        });
    });
});

function setUpActor(sandbox: SinonSandbox) {
    const actor = sandbox.createStubInstance(SplittermondActor);
    const dataModel = sandbox.createStubInstance(CharacterDataModel);
    Object.defineProperty(dataModel, "experience", {
        value: { heroLevel: 1 },
        enumerable: true,
        writable: false,
    });
    Object.defineProperty(actor, "getFlag", { value: sandbox.stub(), enumerable: true, writable: false });
    Object.defineProperty(actor, "modifier", { value: new ModifierManager(), enumerable: true, writable: false });
    Object.defineProperty(actor, "system", { value: dataModel, enumerable: true, writable: true });
    Object.defineProperty(actor, "attributes", { value: {}, enumerable: true, writable: true });
    Object.defineProperty(actor, "uuid", { value: "Actor.test-actor-uuid", enumerable: true, writable: false });
    Object.defineProperty(actor.system, "skills", { value: {}, enumerable: true, writable: true });
    Object.defineProperty(actor, "items", { value: [], enumerable: true, writable: true });
    Object.defineProperty(actor, "bonusCap", {
        value: { display: "99", expression: of(99), calculate: () => Promise.resolve(99) },
        enumerable: true,
        writable: false,
    });
    actor.findItem.callThrough();
    actor.update.callThrough();
    dataModel.updateSource.callThrough();
    return actor;
}

type ModifierPartial = Omit<Partial<IModifier>, "attributes"> & { attributes?: Partial<IModifier["attributes"]> };
function getModifier(mod: ModifierPartial = {}): IModifier {
    const value = mod.value ?? of(1);
    const mock: IModifier = {
        groupId: mod.groupId ?? "test.modifier",
        attributes: {
            ...mod.attributes,
            name: mod.attributes?.name ?? "Test Modifier",
            type: mod.attributes?.type ?? "innate",
        },
        selectable: mod.selectable ?? false,
        isBonus: (mod.value && isGreaterZero(mod.value)) ?? true,
        isMalus: (mod.value && isLessThanZero(mod.value)) ?? false,
        value,
        addTooltipFormulaElements: () => {},
        applyMultiplier: () => mock,
    };
    return { ...mock, ...mod, attributes: { ...mock.attributes, ...mod.attributes } };
}
