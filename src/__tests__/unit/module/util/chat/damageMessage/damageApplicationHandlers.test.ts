import { damageHandlers } from "../../../../../../module/util/chat/damageChatMessage/damageApplicationHandlers";
import { createDamageEvent, createDamageImplement } from "../../damage/damageEventTestHelper";
import { beforeEach, describe, it } from "mocha";
import sinon, { SinonSandbox, SinonStubbedInstance } from "sinon";
import { foundryApi } from "../../../../../../module/api/foundryApi";
import { expect } from "chai";
import { UserModificationDialogue } from "../../../../../../module/util/chat/damageChatMessage/userDialogue/UserModificationDialogue";
import SplittermondActor from "../../../../../../module/actor/actor";
import { PrimaryCost } from "../../../../../../module/util/costs/PrimaryCost";
import { Cost } from "../../../../../../module/util/costs/Cost";
import { referencesUtils } from "../../../../../../module/data/references/referencesUtils";
import { AgentReference } from "../../../../../../module/data/references/AgentReference";

describe("damageApplicationHandlers", () => {
    let sandbox: sinon.SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        sandbox.stub(foundryApi, "format").returnsArg(0);
    });
    afterEach(() => sandbox.restore());

    it("deducts damage reduction per interval before offering the combined damage", async () => {
        const target = createAgentReference(sandbox, 1);
        const actor = target.getAgent();
        Object.defineProperty(actor, "isOwner", { value: true });
        Object.defineProperty(actor, "damageReduction", { value: { calculate: async () => 2 } });
        const event = createDamageEvent(sandbox, { implements: [createDamageImplement(5, 1)] });
        const dialog = mockDialog(sandbox, "Aborted");

        await damageHandlers.applyConditionDamage(event, target, 4);

        const [report] = dialog.getUserAdjustedDamage.firstCall.args;
        expect(report.totalDamage.length).to.equal(16);
        expect(report.damageReduction.length).to.equal(8);
        expect(report.overriddenReduction.length).to.equal(4);
    });

    it("reports all ignored reduction for grouped condition damage even when the target is immune", async () => {
        const target = createAgentReference(sandbox, 1);
        Object.defineProperty(target.getAgent(), "isOwner", { value: true });
        sandbox.stub(target.getAgent(), "damageReduction").get(() => ({ calculate: async () => 10 }));
        const event = createDamageEvent(sandbox);
        event.updateSource({ ignoreDamageReduction: true });
        sandbox
            .stub(foundryApi.hooks, "call")
            .withArgs("splittermond.damage.onEventImmunity", sinon.match.any, sinon.match.any, sinon.match.any)
            .callsFake((_, __, ___, immunities) => immunities.push({ name: "Betäubungsimmunität" }));
        const dialog = mockDialog(sandbox, "Aborted");

        await damageHandlers.applyConditionDamage(event, target, 4);

        const [report] = dialog.getUserAdjustedDamage.firstCall.args;
        expect(report.records[0].immunity?.name).to.equal("Betäubungsimmunität");
        expect(report.totalDamage.length).to.equal(0);
        expect(report.damageReduction.length).to.equal(40);
        expect(report.overriddenReduction.length).to.equal(40);
    });

    it("does not redirect a deleted condition target to the selected actor", async () => {
        const target = sandbox.createStubInstance(AgentReference);
        target.getAgent.throws();
        const warn = sandbox.stub(foundryApi, "warnUser");
        const dialog = sandbox.stub(UserModificationDialogue, "create");

        await damageHandlers.applyConditionDamage(createDamageEvent(sandbox), target);

        sinon.assert.calledWith(warn, "splittermond.chatCard.damageMessage.noActorFound");
        sinon.assert.notCalled(dialog);
    });

    it("requires ownership before opening the condition damage dialog", async () => {
        const target = createAgentReference(sandbox, 1);
        Object.defineProperty(target.getAgent(), "isOwner", { value: false });
        const warn = sandbox.stub(foundryApi, "warnUser");
        const dialog = sandbox.stub(UserModificationDialogue, "create");

        await damageHandlers.applyConditionDamage(createDamageEvent(sandbox), target);

        sinon.assert.calledWith(warn, "splittermond.chatCard.damageMessage.notOwner");
        sinon.assert.notCalled(dialog);
    });

    describe("applyDamageToTargets", () => {
        for (const [ignoreDamageReduction, ignored] of [
            [false, 0],
            [true, 10],
        ] as const) {
            it(`offers zero damage and reports ${ignored} ignored reduction for an immune target`, async () => {
                const actor = createTargetActor(sandbox, 0);
                sandbox.stub(actor, "damageReduction").get(() => ({ calculate: async () => 10 }));
                sandbox.stub(actor, "protectedDamageReduction").get(() => ({ calculate: async () => 2 }));
                sandbox.stub(foundryApi, "currentUser").get(() => ({ targets: new Set([{ document: { actor } }]) }));
                sandbox
                    .stub(foundryApi.hooks, "call")
                    .withArgs("splittermond.damage.onEventImmunity", sinon.match.any, sinon.match.any, sinon.match.any)
                    .callsFake((_, __, ___, immunities) => immunities.push({ name: "Betäubungsimmunität" }));
                const event = createDamageEvent(sandbox, { implements: [createDamageImplement(14, 3)] });
                event.updateSource({ ignoreDamageReduction });
                const dialog = mockDialog(sandbox, "Aborted");

                await damageHandlers.applyDamageToTargets(event);

                const [report] = dialog.getUserAdjustedDamage.firstCall.args;
                expect(report.records[0].immunity?.name).to.equal("Betäubungsimmunität");
                expect(report.damageReduction.length).to.equal(10);
                expect(report.overriddenReduction.length).to.equal(ignored);
                expect(report.totalFromImplements.length).to.equal(0);
                expect(report.totalDamage.length).to.equal(0);
            });
        }

        it("should warn user if no target is selected", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(foundryApi, "currentUser").get(() => createMockUser(sandbox, 0));
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());

            await damageHandlers.applyDamageToTargets(
                createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] })
            );

            expect(warnUser.calledOnce).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.called).to.be.false;
        });
        it("should apply damage to all targets", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(foundryApi, "currentUser").get(() => createMockUser(sandbox, 3));
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());
            const report = createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] });

            await damageHandlers.applyDamageToTargets(report);

            expect(warnUser.calledOnce).to.be.false;
            expect(dialogMock.getUserAdjustedDamage.calledThrice).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.args.map((arg) => arg[0].totalDamage.length)).to.deep.equal([
                report.totalDamage(),
                report.totalDamage(),
                report.totalDamage(),
            ]);
            expect(
                dialogMock.getUserAdjustedDamage.args.map(
                    (arg) => (arg[0].target as SinonStubbedInstance<SplittermondActor>).applyCost.called
                )
            ).to.deep.equal([true, true, true]);
        });

        it("should do nothing if user aborts", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(foundryApi, "currentUser").get(() => createMockUser(sandbox, 2));
            const dialogMock = mockDialog(sandbox, "Aborted");
            const report = createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] });

            await damageHandlers.applyDamageToTargets(report);

            expect(warnUser.calledOnce).to.be.false;
            expect(dialogMock.getUserAdjustedDamage.calledTwice).to.be.true;
            expect(
                dialogMock.getUserAdjustedDamage.args.map(
                    (arg) => (arg[0].target as SinonStubbedInstance<SplittermondActor>).applyCost.called
                )
            ).to.deep.equal([false, false]);
        });
    });

    describe("applyDamageToUserTargets", () => {
        it("should warn user if actor", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());
            const report = createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] });
            sandbox.stub(report, "causer").get(() => null);

            await damageHandlers.applyDamageToUserTargets(report);

            expect(warnUser.calledOnce).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.called).to.be.false;
        });
        it("should warn user if user is found", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(foundryApi, "users").get(() => []);
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());

            await damageHandlers.applyDamageToUserTargets(
                createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] })
            );

            expect(warnUser.calledOnce).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.called).to.be.false;
        });
        it("should warn user if no target is selected", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(foundryApi, "users").get(() => [createMockUser(sandbox, 0)]);
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());

            await damageHandlers.applyDamageToUserTargets(
                createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] })
            );

            expect(warnUser.calledOnce).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.called).to.be.false;
        });

        it("should apply damage to all targets", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(foundryApi, "users").get(() => [createMockUser(sandbox, 3)]);
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());
            const report = createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] });

            await damageHandlers.applyDamageToUserTargets(report);

            expect(warnUser.calledOnce).to.be.false;
            expect(dialogMock.getUserAdjustedDamage.calledThrice).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.args.map((arg) => arg[0].totalDamage.length)).to.deep.equal([
                report.totalDamage(),
                report.totalDamage(),
                report.totalDamage(),
            ]);
            expect(
                dialogMock.getUserAdjustedDamage.args.map(
                    (arg) => (arg[0].target as SinonStubbedInstance<SplittermondActor>).applyCost.called
                )
            ).to.deep.equal([true, true, true]);
        });

        it("should do nothing if user aborts", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(foundryApi, "users").get(() => [createMockUser(sandbox, 2)]);
            const dialogMock = mockDialog(sandbox, "Aborted");
            const report = createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] });

            await damageHandlers.applyDamageToUserTargets(report);

            expect(warnUser.calledOnce).to.be.false;
            expect(dialogMock.getUserAdjustedDamage.calledTwice).to.be.true;
            expect(
                dialogMock.getUserAdjustedDamage.args.map(
                    (arg) => (arg[0].target as SinonStubbedInstance<SplittermondActor>).applyCost.called
                )
            ).to.deep.equal([false, false]);
        });
    });

    describe("applyDamageToSelf", () => {
        it("should warn user if no actor on user", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(referencesUtils).findBestUserActor.throws(new Error("buya"));
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());

            await damageHandlers.applyDamageToSelf(
                createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] })
            );

            expect(warnUser.calledOnce).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.called).to.be.false;
        });
        it("should apply damage to self", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(referencesUtils).findBestUserActor.returns(createAgentReference(sandbox, 5));
            const dialogMock = mockDialog(sandbox, new Cost(0, 1, false, true).asPrimaryCost());
            const report = createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] });

            await damageHandlers.applyDamageToSelf(report);

            expect(warnUser.calledOnce).to.be.false;
            expect(dialogMock.getUserAdjustedDamage.calledOnce).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.firstCall.args[0].totalDamage.length).to.deep.equal(
                report.totalDamage()
            );
            expect(
                (dialogMock.getUserAdjustedDamage.firstCall.args[0].target as SinonStubbedInstance<SplittermondActor>)
                    .applyCost.called
            ).to.be.true;
        });

        it("should do nothing if user aborts", async () => {
            const warnUser = sandbox.stub(foundryApi, "warnUser");
            sandbox.stub(referencesUtils).findBestUserActor.returns(createAgentReference(sandbox, 5));
            const dialogMock = mockDialog(sandbox, "Aborted");
            const report = createDamageEvent(sandbox, { implements: [createDamageImplement(10, 1)] });

            await damageHandlers.applyDamageToSelf(report);

            expect(warnUser.calledOnce).to.be.false;
            expect(dialogMock.getUserAdjustedDamage.calledOnce).to.be.true;
            expect(dialogMock.getUserAdjustedDamage.firstCall.args[0].totalDamage.length).to.deep.equal(
                report.totalDamage()
            );
            expect(
                (dialogMock.getUserAdjustedDamage.firstCall.args[0].target as SinonStubbedInstance<SplittermondActor>)
                    .applyCost.called
            ).to.be.false;
        });
    });
});

function mockDialog(sandbox: sinon.SinonSandbox, adjustmentResult: PrimaryCost | "Aborted") {
    const dialogMock = sandbox.createStubInstance(UserModificationDialogue);
    sandbox.stub(UserModificationDialogue, "create").returns(dialogMock);
    dialogMock.getUserAdjustedDamage.resolves(adjustmentResult);
    return dialogMock;
}

function createMockUser(sandbox: SinonSandbox, targetSize: number) {
    return {
        targets: {
            user: null,
            size: targetSize,
            [Symbol.iterator]() {
                return createMockTarget(sandbox, targetSize);
            },
        },
    };
}

function* createMockTarget(sandbox: SinonSandbox, targetSize: number): Generator<Token> {
    for (let i = 0; i < targetSize; i++) {
        yield {
            document: {
                parent: { id: "sceneId" } as any, //No point setting up an entire document for this test
                actor: createTargetActor(sandbox, i),
                id: `${i}`,
                metadata: {} as any, //No point in mocking metadata for this test
                documentName: "Token",
                uuid: `Token.${i}`,
                folder: "",
                updateSource: function (): void {},
                prepareBaseData: function (): void {},
                prepareDerivedData: function (): void {},
                toObject: function () {},
                getFlag: function () {},
                setFlag: function () {
                    return Promise.resolve(this);
                },
                update(): Promise<FoundryDocument> {
                    return Promise.resolve(this as TokenDocument);
                },
            } as unknown as TokenDocument,
        } as Token;
    }
}

function createAgentReference(sandbox: SinonSandbox, id: number) {
    const ref = sandbox.createStubInstance(AgentReference);
    ref.getAgent.returns(createTargetActor(sandbox, id));
    return ref;
}

function createTargetActor(sandbox: SinonSandbox, id: number) {
    const actor = sandbox.createStubInstance(SplittermondActor);
    actor.name = `Victim${id}`;
    sandbox.stub(actor, "resistances").get(() => ({ display: "", calculate: () => Promise.resolve({ physical: 0 }) }));
    sandbox.stub(actor, "weaknesses").get(() => ({ display: "", calculate: () => Promise.resolve({ physical: 0 }) }));
    sandbox.stub(actor, "damageReduction").get(() => ({ display: "0", calculate: () => Promise.resolve(0) }));
    sandbox.stub(actor, "protectedDamageReduction").get(() => ({ display: "0", calculate: () => Promise.resolve(0) }));
    return actor;
}
