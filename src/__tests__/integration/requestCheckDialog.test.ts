import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";
import type SplittermondActor from "module/actor/actor";
import CheckDialog from "module/apps/dialog/check-dialog";
import RequestCheckDialog from "module/apps/dialog/RequestCheckDialog";
import { requestSkillCheck, skillCheck } from "module/util/macros";
import sinon from "sinon";
import { passesEventually } from "../util";
import { deleteTestMessages, withActor, withPlayer, withScene, withUnlinkedToken } from "./fixtures";

export function requestCheckDialogTests(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;

    describe("Request skill check", () => {
        const sandbox = sinon.createSandbox();
        const messages: string[] = [];
        let dialog: RequestCheckDialog | CheckDialog | undefined;

        async function openRequest(skill = "athletics") {
            const render = sandbox.spy(RequestCheckDialog.prototype, "render");
            const createMessage = foundryApi.createChatMessage.bind(foundryApi);
            sandbox.stub(foundryApi, "createChatMessage").callsFake(async (data) => {
                const message = await createMessage(data);
                messages.push(message.id);
                return message;
            });
            await requestSkillCheck(skill, 21);
            dialog = await render.firstCall.returnValue;
            const close = sandbox.spy(dialog, "close");
            const form = dialog.element;
            return {
                form,
                async submit(action: string) {
                    form.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
                    await passesEventually(() => expect(close.called, "request dialog should close").to.be.true);
                    await close.firstCall.returnValue;
                },
            };
        }

        async function openRoll(source?: SplittermondActor) {
            const render = sandbox.spy(CheckDialog.prototype, "render");
            const roll = source
                ? source.rollSkill("athletics", { difficulty: 21 })
                : skillCheck("athletics", { difficulty: 21 });
            await passesEventually(() => expect(render.called, "skill dialog should open").to.be.true);
            dialog = await render.firstCall.returnValue;
            const form = dialog.element;
            const picker = form.querySelector<HTMLButtonElement>(".actor-picker button");
            return {
                form,
                picker,
                async choose(key: string, name: string) {
                    picker!.click();
                    form.querySelector<HTMLElement>(`[role="option"][data-key="${key}"]`)!.click();
                    await passesEventually(() =>
                        expect(form.querySelector(".actor-picker button")?.textContent?.trim()).to.equal(name)
                    );
                },
                submit() {
                    form.querySelector<HTMLButtonElement>('[data-action="standard"]')!.click();
                    return roll;
                },
            };
        }

        function checkSteps(form: HTMLElement, field: string, initial: number) {
            const input = form.querySelector<HTMLInputElement>(`input[name="${field}"]`)!;
            const buttons = Array.from(input.parentElement!.querySelectorAll("button"));
            expect(buttons, field).to.have.length(6);
            let value = initial;
            for (const [index, delta] of [-5, -3, -1, 1, 3, 5].entries()) {
                buttons[index].click();
                value += delta;
                expect(input.value).to.equal(String(value));
            }
        }

        afterEach(async () => {
            sandbox.restore();
            try {
                if (dialog?.rendered) await dialog.close();
            } finally {
                dialog = undefined;
                await deleteTestMessages(messages.splice(0));
            }
        });

        it("closes without sending a request when cancelled", async () => {
            const request = await openRequest();

            await request.submit("cancel");

            expect(request.form.isConnected, "request dialog is still open").to.be.false;
            expect(messages, "chat messages sent after cancellation").to.be.empty;
        });

        it("defaults to the first skill and retains a clicked magic skill when the search is dismissed", async () => {
            const request = await openRequest("");
            const skill = request.form.querySelector<HTMLButtonElement>('button[name="skill"]')!;
            expect(skill.value).to.equal("acrobatics");

            skill.click();
            request.form.querySelector<HTMLElement>('[data-key="firemagic"]')!.click();
            skill.click();
            const search = request.form.querySelector<HTMLInputElement>('[role="combobox"]')!;
            expect(request.form.querySelector('[aria-selected="true"]')?.id).to.equal(
                search.getAttribute("aria-activedescendant")
            );
            search.value = "[]";
            search.dispatchEvent(new Event("input", { bubbles: true }));
            expect(request.form.querySelector<HTMLElement>('[role="status"]')!.hidden).to.be.false;
            search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

            expect(skill.getAttribute("aria-expanded")).to.equal("false");
            expect(skill.value).to.equal("firemagic");
            await request.submit("cancel");
            expect(messages).to.be.empty;
        });

        it("selects a matching skill with Enter and sends the edited request only on confirmation", async () => {
            const request = await openRequest();
            const skill = request.form.querySelector<HTMLButtonElement>('button[name="skill"]')!;
            expect(skill?.textContent?.trim()).to.equal("Athletik");
            request.form.querySelector<HTMLButtonElement>('[data-action="inc-value-5"]')!.click();

            skill.click();
            const search = request.form.querySelector<HTMLInputElement>('[role="combobox"]')!;
            search.value = "KrOb";
            search.dispatchEvent(new Event("input", { bubbles: true }));
            const matches = request.form.querySelectorAll<HTMLElement>('[role="option"]:not([hidden])');
            expect(Array.from(matches, (option) => option.dataset.key)).to.deep.equal(["acrobatics"]);
            search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

            expect(skill.textContent?.trim()).to.equal("Akrobatik");
            expect(messages).to.be.empty;
            await request.submit("ok");
            expect(messages).to.have.length(1);
            expect(foundryApi.messages.get(messages[0]).content).to.contain("@SkillCheck[Akrobatik gegen 26]");
        });

        it("posts a highlighted, public skill link without asking for a speaker", async () => {
            const request = await openRequest();
            expect(request.form.querySelector('[name="speaker"]')).to.be.null;

            checkSteps(request.form, "difficulty", 21);
            await request.submit("ok");

            expect(messages).to.have.length(1);
            const message = foundryApi.messages.get(messages[0]);
            expect(message.whisper).to.be.empty;
            expect(message.content).to.contain("@SkillCheck[Athletik gegen 21]");
            await passesEventually(() => {
                const link = document.querySelector<HTMLElement>(
                    `[data-message-id="${message.id}"] .skill-check-request a.rollable`
                );
                expect(link?.dataset.skill).to.equal("athletics");
                expect(link?.dataset.difficulty).to.equal("21");
            });
        });

        it(
            "rolls for the only available world character and provides matching value controls",
            withActor(async (actor) => {
                const check = await openRoll();
                expect(check.picker).to.be.null;
                expect(check.form.querySelector("img")?.title).to.equal(actor.name);
                checkSteps(check.form, "modifier", 0);
                checkSteps(check.form, "difficulty", 21);

                const result = await check.submit();
                expect(result && "speaker" in result && result.speaker.actor).to.equal(actor.id);
            })
        );

        it(
            "waits for a choice when several characters are available and no speaker is assigned",
            withActor(
                withActor(async (actor) => {
                    const check = await openRoll();
                    const rollButton = check.form.querySelector<HTMLButtonElement>('[data-action="standard"]')!;
                    expect(rollButton.disabled).to.be.true;

                    await check.choose(actor.uuid, actor.name);

                    expect(rollButton.disabled).to.be.false;
                    expect(check.form.querySelector("img")?.title).to.equal(actor.name);
                })
            )
        );

        it(
            "preselects the controlled token and switches to a world character via the keyboard without rolling",
            withUnlinkedToken(
                withActor(async (actor, token) => {
                    await foundryApi.scenes.get(token.parent.id)!.view();
                    token.object.control();
                    const check = await openRoll();
                    expect(check.picker?.textContent?.trim()).to.equal(token.name);

                    check.picker!.click();
                    const search = check.form.querySelector<HTMLInputElement>('[role="combobox"]')!;
                    search.value = actor.name.toUpperCase();
                    search.dispatchEvent(new Event("input", { bubbles: true }));
                    const matches = check.form.querySelectorAll<HTMLElement>('[role="option"]:not([hidden])');
                    expect(Array.from(matches, (option) => option.dataset.key)).to.deep.equal([actor.uuid]);
                    for (const key of ["ArrowDown", "Enter"]) {
                        search.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
                    }

                    await passesEventually(() => expect(check.form.querySelector("img")?.title).to.equal(actor.name));
                    const result = await check.submit();
                    expect(result && "speaker" in result && result.speaker.actor).to.equal(actor.id);
                })
            )
        ).timeout(10000);

        it(
            "lets the GM switch from a character to an unlinked token, preserving the edited difficulty",
            withUnlinkedToken(
                withActor(async (actor, token) => {
                    await foundryApi.scenes.get(token.parent.id)!.view();
                    token.object.control();
                    const check = await openRoll(actor);
                    expect(check.picker?.textContent?.trim()).to.equal(actor.name);
                    check.form.querySelector<HTMLInputElement>('[name="difficulty"]')!.value = "24";

                    await check.choose(token.uuid, token.name);

                    expect(check.form.querySelector<HTMLInputElement>('[name="difficulty"]')?.value).to.equal("24");
                    const result = await check.submit();
                    expect(result && "speaker" in result && result.speaker.token).to.equal(token.id);
                })
            )
        ).timeout(10000);

        it(
            "uses the chosen token as the roll speaker when two linked tokens share a character",
            withScene(
                withActor(async (actor, scene) => {
                    await scene.createEmbeddedDocuments("Token", [
                        { type: "base", actorId: actor.id, actorLink: true, name: "First", x: 0, y: 0 },
                        { type: "base", actorId: actor.id, actorLink: true, name: "Second", x: 200, y: 0 },
                    ]);
                    await scene.view();
                    const [first, second] = scene.tokens.contents;
                    first.object.control();
                    const check = await openRoll();
                    expect(check.picker?.textContent?.trim()).to.equal(first.name);

                    await check.choose(second.uuid, second.name);
                    const result = await check.submit();

                    expect(result && "speaker" in result && result.speaker.token).to.equal(second.id);
                    expect(first.object.controlled).to.be.true;
                })
            )
        ).timeout(10000);

        it(
            "offers players only owned tokens and refuses to roll after ownership is revoked",
            withUnlinkedToken(
                withActor(
                    withPlayer(async (player, other, token) => {
                        const owner = foundryApi.getActor(token.actor.id)!;
                        await owner.update({ ownership: { [player.id]: 3 } });
                        await other.update({ ownership: { [player.id]: 2 } });
                        const scene = foundryApi.scenes.get(token.parent.id)!;
                        await scene.createEmbeddedDocuments("Token", [
                            { type: "base", actorId: other.id, actorLink: true, name: "Observer only" },
                            { type: "base", actorId: owner.id, actorLink: false, name: "Hidden", hidden: true },
                        ]);
                        await scene.view();
                        sandbox.stub(foundryApi, "currentUser").get(() => player);
                        const inform = sandbox.stub(foundryApi, "informUser");
                        const check = await openRoll();
                        expect(check.picker).to.be.null;
                        expect(check.form.querySelector("img")?.title).to.equal(token.actor.name);

                        await owner.update({ ownership: { [player.id]: 2 } });
                        const result = await check.submit();

                        expect(result).to.be.undefined;
                        expect(inform.calledWith("splittermond.noRollActor")).to.be.true;
                    })
                )
            )
        ).timeout(10000);
    });
}
