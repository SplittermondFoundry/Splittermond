import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import sinon from "sinon";
import type SplittermondActor from "module/actor/actor";
import type Skill from "module/actor/skill";
import { foundryApi } from "module/api/foundryApi";
import CheckDialog from "module/apps/dialog/check-dialog";
import { withActor } from "../fixtures";
import { passesEventually } from "../../util";

const checks = {
    skill: (actor: SplittermondActor) => actor.skills.arcanelore.roll({}),
    attack: (actor: SplittermondActor) => actor.attacks.find((attack) => attack.id === "weaponless")!.roll(),
};

export function checkDialogTest({ describe, it, expect }: QuenchBatchContext) {
    function watchCheckDialogs() {
        const render = sinon.spy(CheckDialog.prototype, "render");
        return {
            async getElement(expectedCount = 1) {
                await passesEventually(() => expect(render.callCount).to.equal(expectedCount));
                return (await render.lastCall.returnValue).element;
            },
            async [Symbol.asyncDispose]() {
                render.restore();
                for (const rendered of render.returnValues) await (await rendered).close();
            },
        };
    }

    describe("Arcane Lore checks against zero", function () {
        // A real roll also waits for the chat notification to finish rendering during cleanup.
        this.timeout(10000);

        function expectZeroDifficulty(result: Awaited<ReturnType<Skill["roll"]>>) {
            if (!result || !("content" in result)) throw new Error("Expected a skill check chat message");
            expect(result.getFlag("splittermond", "check")).to.include({ difficulty: 0, hideDifficulty: false });
            const card = new DOMParser().parseFromString(result.content, "text/html");
            expect(card.querySelector(".difficulty")?.textContent, "difficulty on the card").to.equal("0");
            expect(card.querySelector(".degree-of-success"), "degrees of success on the card").to.exist;
        }

        it(
            "shows the supplied zero and uses it when submitted unchanged",
            withActor(async (actor) => {
                await using dialog = watchCheckDialogs();
                const roll = actor.skills.arcanelore.roll({ difficulty: 0 });
                const element = await dialog.getElement();
                expect(element.querySelector<HTMLInputElement>('[name="difficulty"]')!.value).to.equal("0");

                element.querySelector<HTMLButtonElement>('[data-action="standard"]')!.click();

                expectZeroDifficulty(await roll);
            })
        );

        it(
            "offers the default when omitted and accepts zero entered in the dialog",
            withActor(async (actor) => {
                await using dialog = watchCheckDialogs();
                const roll = actor.skills.arcanelore.roll({});
                const element = await dialog.getElement();
                const difficulty = element.querySelector<HTMLInputElement>('[name="difficulty"]')!;
                expect(difficulty.value).to.equal("15");

                difficulty.value = "0";
                element.querySelector<HTMLButtonElement>('[data-action="standard"]')!.click();

                expectZeroDifficulty(await roll);
            })
        );

        it(
            "uses the supplied zero without opening a dialog",
            withActor(async (actor) => {
                const result = await actor.skills.arcanelore.roll({ difficulty: 0, askUser: false });

                expectZeroDifficulty(result);
            })
        );
    });

    describe("Closing a check without rolling", function () {
        // Includes two dialog lifecycles, a real roll and chat notification cleanup.
        this.timeout(10000);

        for (const [kind, roll] of Object.entries(checks)) {
            it(
                `cancels the ${kind} without costs or chat and allows an immediate retry`,
                withActor(async (actor) => {
                    const sandbox = sinon.createSandbox();
                    await using dialogs = watchCheckDialogs();
                    const messages = sandbox.spy(foundryApi, "createChatMessage");
                    const ticks = sandbox.spy(actor, "addTicks");
                    const costs = sandbox.spy(actor, "applyCost");
                    try {
                        const first = roll(actor);
                        const element = await dialogs.getElement();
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
                        const retry = await dialogs.getElement(2);
                        retry.querySelector<HTMLButtonElement>('[data-action="standard"]')!.click();

                        expect(await second, "retry result").to.be.ok;
                        expect(messages.callCount, "only the retry posts a card").to.equal(1);
                    } finally {
                        sandbox.restore();
                    }
                })
            );
        }
    });
}
