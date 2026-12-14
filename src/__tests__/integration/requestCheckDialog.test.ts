import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";
import CheckDialog from "module/apps/dialog/check-dialog";
import RequestCheckDialog from "module/apps/dialog/RequestCheckDialog";
import { requestSkillCheck, skillCheck } from "module/util/macros";
import sinon from "sinon";
import { passesEventually } from "../util";
import { deleteTestMessages, withActor, withPlayer, withUnlinkedToken } from "./fixtures";

export function requestCheckDialogTests(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;

    describe("Request skill check", () => {
        const sandbox = sinon.createSandbox();
        const messages: string[] = [];
        let dialog: RequestCheckDialog | CheckDialog | undefined;

        async function openRequest() {
            const render = sandbox.spy(RequestCheckDialog.prototype, "render");
            const createMessage = foundryApi.createChatMessage.bind(foundryApi);
            sandbox.stub(foundryApi, "createChatMessage").callsFake(async (data) => {
                const message = await createMessage(data);
                messages.push(message.id);
                return message;
            });
            await requestSkillCheck("athletics", 21);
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

        async function openRoll() {
            const render = sandbox.spy(CheckDialog.prototype, "render");
            const roll = skillCheck("athletics", { difficulty: 21 });
            await passesEventually(() => expect(render.called, "skill dialog should open").to.be.true);
            dialog = await render.firstCall.returnValue;
            const form = dialog.element;
            const select = form.querySelector<HTMLSelectElement>('[name="actor"]');
            return {
                form,
                select,
                async choose(key: string, name: string) {
                    const picker = form.querySelector<HTMLSelectElement>('[name="actor"]')!;
                    picker.value = key;
                    picker.dispatchEvent(new Event("change", { bubbles: true }));
                    await passesEventually(() => expect(form.querySelector("img")?.title).to.equal(name));
                },
                submit() {
                    form.querySelector<HTMLButtonElement>('[data-action="standard"]')!.click();
                    return roll;
                },
            };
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

        it("posts a highlighted, public skill link without asking for a speaker", async () => {
            const request = await openRequest();
            expect(request.form.querySelector('[name="speaker"]')).to.be.null;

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
            "opens a skill check without a token and rolls for the chosen world character",
            withActor(async (actor) => {
                const check = await openRoll();
                expect(check.select?.value).to.equal("");
                expect(check.form.querySelector<HTMLButtonElement>('[data-action="standard"]')?.disabled).to.be.true;

                await check.choose(actor.uuid, actor.name);

                const result = await check.submit();
                expect(result && "speaker" in result && result.speaker.actor).to.equal(actor.id);
            })
        );

        it(
            "keeps the normal skill dialog for a controlled token",
            withUnlinkedToken(async (token) => {
                await foundryApi.scenes.get(token.parent.id)!.view();
                token.object.control();

                const check = await openRoll();

                expect(check.select).to.be.null;
                expect(check.form.querySelector("img")?.title).to.equal(token.actor.name);
            })
        ).timeout(10000);

        it(
            "lets the GM switch from a character to an unlinked token, preserving the edited difficulty",
            withUnlinkedToken(
                withActor(async (actor, token) => {
                    await foundryApi.scenes.get(token.parent.id)!.view();
                    sandbox
                        .stub(foundryApi, "getSpeaker")
                        .returns({ actor: actor.id, alias: actor.name, token: null, scene: token.parent.id });
                    const check = await openRoll();
                    expect(check.select?.value).to.equal(actor.uuid);
                    check.form.querySelector<HTMLInputElement>('[name="difficulty"]')!.value = "24";

                    await check.choose(token.uuid, token.actor.name);

                    expect(check.form.querySelector<HTMLInputElement>('[name="difficulty"]')?.value).to.equal("24");
                    const result = await check.submit();
                    expect(result && "speaker" in result && result.speaker.token).to.equal(token.id);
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
                        const choices = Array.from(check.select!.options, (option) => option.value).filter(Boolean);
                        expect(choices).to.deep.equal([token.uuid]);
                        await check.choose(token.uuid, token.actor.name);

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
