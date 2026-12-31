import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import sinon from "sinon";
import type SplittermondActor from "module/actor/actor";
import { foundryApi } from "module/api/foundryApi";
import CheckDialog from "module/apps/dialog/check-dialog";
import { withActor } from "../fixtures";
import { passesEventually } from "../../util";

const checks = {
    skill: (actor: SplittermondActor) => actor.skills.arcanelore.roll({}),
    attack: (actor: SplittermondActor) => actor.attacks.find((attack) => attack.id === "weaponless")!.roll(),
};

export function checkDialogTest({ describe, it, expect }: QuenchBatchContext) {
    describe("Closing a check without rolling", function () {
        // Includes two dialog lifecycles, a real roll and chat notification cleanup.
        this.timeout(10000);

        for (const [kind, roll] of Object.entries(checks)) {
            it(
                `cancels the ${kind} without costs or chat and allows an immediate retry`,
                withActor(async (actor) => {
                    const sandbox = sinon.createSandbox();
                    const render = sandbox.spy(CheckDialog.prototype, "render");
                    const messages = sandbox.spy(foundryApi, "createChatMessage");
                    const ticks = sandbox.spy(actor, "addTicks");
                    const costs = sandbox.spy(actor, "applyCost");
                    try {
                        const first = roll(actor);
                        await passesEventually(() => expect(render.callCount).to.equal(1));
                        const dialog = await render.firstCall.returnValue;
                        const element = dialog.element;
                        element.querySelector<HTMLButtonElement>('[data-action="close"]')!.click();

                        await passesEventually(
                            () => expect(element.isConnected, "check window closed").to.be.false,
                            2000
                        );
                        expect(
                            await Promise.race([first, Promise.resolve("pending")]),
                            `${kind} cancellation`
                        ).to.equal(false);
                        expect(messages.callCount, "chat cards").to.equal(0);
                        expect(ticks.callCount, "tick charges").to.equal(0);
                        expect(costs.callCount, "resource costs").to.equal(0);

                        const second = roll(actor);
                        await passesEventually(() => expect(render.callCount).to.equal(2));
                        const retry = await render.secondCall.returnValue;
                        retry.element.querySelector<HTMLButtonElement>('[data-action="standard"]')!.click();

                        expect(await second, "retry result").to.be.ok;
                        expect(messages.callCount, "only the retry posts a card").to.equal(1);
                    } finally {
                        sandbox.restore();
                        for (const rendered of render.returnValues) {
                            await (await rendered).close();
                        }
                    }
                })
            );
        }
    });
}
