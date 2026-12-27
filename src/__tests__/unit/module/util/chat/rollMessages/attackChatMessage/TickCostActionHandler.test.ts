import { describe } from "mocha";
import sinon, { SinonSandbox } from "sinon";
import { setUpMockActor, WithMockedRefs } from "./attackRollMessageTestHelper";
import { TickCostActionHandler } from "module/util/chat/rollMessages/attackChatMessage/TickCostActionHandler";
import { AgentReference } from "module/data/references/AgentReference";
import { expect } from "chai";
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

    describe("Consuming ticks", () => {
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

        it("should not render action if its not an option", () => {
            const underTest = setUpTickActionHandler(sandbox);
            underTest.updateSource({ isOption: false });

            const actions = underTest.renderActions();

            expect(actions).to.have.length(0);
        });

        it("should send tick usage to the actor", async () => {
            const underTest = setUpTickActionHandler(sandbox);

            await underTest.useAction({ action: "advanceToken" });

            sinon.assert.calledOnceWithExactly(underTest.actorReference.getAgent().addTicks, 3, {
                askPlayer: false,
                requireUniqueCombatant: true,
            });
        });

        it("charges once for simultaneous clicks and marks the action used only after booking", async () => {
            const underTest = setUpTickActionHandler(sandbox);
            const addTicks = underTest.actorReference.getAgent().addTicks;
            addTicks.resolves(true);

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
    const actor = setUpMockActor(sandbox);
    return withToObjectReturnsSelf(() => {
        return TickCostActionHandler.initialize(AgentReference.initialize(actor), 3);
    }) as unknown as WithMockedRefs<TickCostActionHandler>; /*TS cannot know tha we're injecting mocks*/
}
