import { describe } from "mocha";
import sinon, { SinonSandbox, SinonStubbedInstance } from "sinon";
import {
    linkSpellAndActor,
    setUpMockActor,
    setUpMockSpellSelfReference,
    WithMockedRefs,
} from "./spellRollMessageTestHelper";
import { TickCostActionHandler } from "module/util/chat/rollMessages/spellChatMessage/TickCostActionHandler";
import { AgentReference } from "module/data/references/AgentReference";
import { expect } from "chai";
import { splittermond } from "module/config";
import SplittermondSpellItem from "module/item/spell";
import { foundryApi } from "module/api/foundryApi";
import { withToObjectReturnsSelf } from "../util";

describe("TickCostActionHandler", () => {
    let sandbox: sinon.SinonSandbox;
    beforeEach(() => {
        sandbox = sinon.createSandbox();
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => key);
    });
    afterEach(() => {
        sandbox.restore();
    });

    describe("options", () => {
        it("should deliver damage addition options", () => {
            const underTest = setUpTickActionHandler(sandbox);

            const options = underTest.renderDegreeOfSuccessOptions();

            expect(options).to.have.length(2);
        });

        it("active options should increase usage", () => {
            const underTest = setUpTickActionHandler(sandbox);

            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();

            expect(underTest.tickReduction).to.equal(2);
        });

        it("unchecking options should reset tick usage", () => {
            const underTest = setUpTickActionHandler(sandbox);

            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();
            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();

            expect(underTest.tickReduction).to.equal(0);
        });

        it("unchecking options come with negative cost", () => {
            const underTest = setUpTickActionHandler(sandbox);

            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();
            const suggestion = underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" });

            expect(suggestion.usedDegreesOfSuccess).to.be.lessThan(0);
        });

        it("should always offer options that are checked", () => {
            const underTest = setUpTickActionHandler(sandbox);
            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" });

            const options = underTest.renderDegreeOfSuccessOptions();
            expect(options).to.have.length(2);
            expect(options.find((o) => o.render.multiplicity === "2")).to.not.be.undefined;
        });

        it("should not render options if they are not an option", () => {
            const underTest = setUpTickActionHandler(sandbox);
            underTest.updateSource({ isOption: false });

            const options = underTest.renderDegreeOfSuccessOptions();
            expect(options).to.have.length(0);
        });

        it("limits release reductions to two ticks even with a tick malus", () => {
            const underTest = setUpTickActionHandler(sandbox);
            underTest.updateSource({ baseTickCost: 8 });

            expect(underTest.renderDegreeOfSuccessOptions().map((option) => option.render.multiplicity)).to.deep.equal([
                "1",
                "2",
            ]);
            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();
            expect(underTest.tickCost).to.equal(6);
            expect(underTest.renderDegreeOfSuccessOptions().map((option) => option.render.multiplicity)).to.deep.equal([
                "2",
            ]);

            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "1" }).action();
            expect(underTest.tickCost).to.equal(6);
            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();
            expect(underTest.tickCost).to.equal(8);
        });

        for (const { maximum, offered, additional } of [
            { maximum: 1, offered: ["1"], additional: "2" },
            { maximum: 4, offered: ["1", "2", "4"], additional: "1" },
        ]) {
            it(`uses the configured maximum of ${maximum} ticks for offering and applying reductions`, () => {
                sandbox.stub(splittermond, "maxReleaseTickReduction").value(maximum);
                const underTest = setUpTickActionHandler(sandbox);
                underTest.updateSource({ baseTickCost: 8 });

                expect(
                    underTest.renderDegreeOfSuccessOptions().map((option) => option.render.multiplicity)
                ).to.deep.equal(offered);
                underTest
                    .useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: `${maximum}` })
                    .action();
                expect(underTest.tickCost).to.equal(8 - maximum);
                expect(
                    underTest.renderDegreeOfSuccessOptions().map((option) => option.render.multiplicity)
                ).to.deep.equal([`${maximum}`]);

                const rejected = underTest.useDegreeOfSuccessOption({
                    action: "castDurationUpdate",
                    multiplicity: additional,
                });
                expect(rejected.usedDegreesOfSuccess).to.equal(0);
                rejected.action();
                expect(underTest.tickCost).to.equal(8 - maximum);

                underTest
                    .useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: `${maximum}` })
                    .action();
                expect(underTest.tickCost).to.equal(8);
            });
        }

        it("preserves the one-tick minimum when the configured reduction limit is higher", () => {
            sandbox.stub(splittermond, "maxReleaseTickReduction").value(4);
            const underTest = setUpTickActionHandler(sandbox);

            expect(underTest.renderDegreeOfSuccessOptions().map((option) => option.render.multiplicity)).to.deep.equal([
                "1",
                "2",
            ]);
            const rejected = underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "4" });
            expect(rejected.usedDegreesOfSuccess).to.equal(0);
            rejected.action();
            expect(underTest.tickCost).to.equal(3);
        });
    });

    describe("Consuming ticks", () => {
        const chatOptions = { askPlayer: false, requireUniqueCombatant: true };

        it("locks the release cost during booking and unlocks it after a failed attempt", async () => {
            const handler = setUpTickActionHandler(sandbox);
            handler.actorReference.getAgent().addTicks.resolves(false);
            const reduction = { action: "castDurationUpdate", multiplicity: "1" };

            const booking = handler.useAction({ action: "advanceToken" });
            const concurrent = handler.useDegreeOfSuccessOption(reduction);
            concurrent.action();
            await booking;

            expect(concurrent.usedDegreesOfSuccess).to.equal(0);
            expect(handler.tickCost).to.equal(3);
            handler.useDegreeOfSuccessOption(reduction).action();
            expect(handler.tickCost).to.equal(2);
        });

        it("keeps the action available after an unsuccessful booking and allows a retry", async () => {
            const handler = setUpTickActionHandler(sandbox);
            const addTicks = handler.actorReference.getAgent().addTicks;
            addTicks.onFirstCall().resolves(false).onSecondCall().resolves(true);

            await handler.useAction({ action: "advanceToken" });
            expect(handler.renderActions()[0].disabled).to.be.false;

            await handler.useAction({ action: "advanceToken" });
            expect(handler.renderActions()[0].disabled).to.be.true;
            sinon.assert.calledTwice(addTicks);
        });

        it("allows releasing spells without an option to reduce their release time", async () => {
            const underTest = setUpTickActionHandler(sandbox);
            underTest.updateSource({ isOption: false });

            const actions = underTest.renderActions();

            expect(actions).to.have.length(1);
            await underTest.useAction({ action: "advanceToken" });
            sinon.assert.calledOnceWithExactly(underTest.actorReference.getAgent().addTicks, 3, chatOptions);
        });

        it("should disable all options after consuming ticks", async () => {
            const underTest = setUpTickActionHandler(sandbox);
            underTest.actorReference.getAgent().addTicks.resolves(true);
            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" });

            await underTest.useAction({ action: "advanceToken" });

            const options = underTest.renderDegreeOfSuccessOptions();

            expect(options).to.have.length(2);
            expect(options.map((o) => o.render.disabled)).to.deep.equal([true, true]);
        });

        it("should send tick usage to the actor", async () => {
            const underTest = setUpTickActionHandler(sandbox);

            await underTest.useAction({ action: "advanceToken" });

            sinon.assert.calledOnceWithExactly(underTest.actorReference.getAgent().addTicks, 3, chatOptions);
        });

        it("should respect cost reductions", async () => {
            const underTest = setUpTickActionHandler(sandbox);

            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();
            await underTest.useAction({ action: "advanceToken" });

            sinon.assert.calledOnceWithExactly(underTest.actorReference.getAgent().addTicks, 1, chatOptions);
        });

        it("charges once for simultaneous clicks and marks the action used only after booking", async () => {
            const underTest = setUpTickActionHandler(sandbox);
            const addTicks = underTest.actorReference.getAgent().addTicks;
            addTicks.resolves(true);

            underTest.useDegreeOfSuccessOption({ action: "castDurationUpdate", multiplicity: "2" }).action();
            const first = underTest.useAction({ action: "advanceToken" });
            const second = underTest.useAction({ action: "advanceToken" });
            expect(underTest.used).to.be.false;
            await Promise.all([first, second]);
            await underTest.useAction({ action: "advanceToken" });

            expect(underTest.used).to.be.true;
            sinon.assert.calledOnce(addTicks);
        });
    });
});

function setUpTickActionHandler(sandbox: SinonSandbox): WithMockedRefs<TickCostActionHandler> {
    const spellReference = setUpMockSpellSelfReference(sandbox);
    setNecessaryDefaultsForSpellproperties(spellReference, sandbox);
    const actor = setUpMockActor(sandbox);
    linkSpellAndActor(spellReference, actor);
    return withToObjectReturnsSelf(() => {
        return TickCostActionHandler.initialize(AgentReference.initialize(actor), spellReference, 3);
    }) as unknown as WithMockedRefs<TickCostActionHandler>; /*TS cannot know tha we're injecting mocks*/
}
function setNecessaryDefaultsForSpellproperties(
    spellMock: SinonStubbedInstance<SplittermondSpellItem>,
    sandbox: sinon.SinonSandbox
) {
    sandbox.stub(spellMock, "degreeOfSuccessOptions").get(
        () =>
            ({
                consumedFocus: true,
                exhaustedFocus: true,
                channelizedFocus: true,
                damage: true,
                castDuration: true,
                effectDuration: true,
                range: true,
                effectArea: true,
            }) as Record<keyof typeof splittermond.spellEnhancement, boolean>
    );
    spellMock.name = "name";
}
