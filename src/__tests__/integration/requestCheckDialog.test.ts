import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";
import RequestCheckDialog from "module/apps/dialog/RequestCheckDialog";
import { requestSkillCheck } from "module/util/macros";
import sinon from "sinon";
import { passesEventually } from "../util";
import { deleteTestMessages, withActor, withUnlinkedToken } from "./fixtures";

export function requestCheckDialogTests(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;

    describe("Request skill check", () => {
        const sandbox = sinon.createSandbox();
        const messages: string[] = [];
        let dialog: RequestCheckDialog | undefined;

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
                speaker: form.querySelector<HTMLSelectElement>('[name="speaker"]')!,
                async submit(action: string) {
                    form.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
                    await passesEventually(() => expect(close.called, "request dialog should close").to.be.true);
                    await close.firstCall.returnValue;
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

        it("allows requests without a character", async () => {
            const request = await openRequest();
            request.speaker.value = "";

            await request.submit("ok");

            expect(messages).to.have.length(1);
            const message = foundryApi.messages.get(messages[0]);
            expect(message.speaker.actor).to.be.null;
            expect(message.speaker.alias).to.equal(foundryApi.currentUser.name);
        });

        it(
            "uses the selected character without a token and keeps the skill check open to everyone",
            withActor(async (actor) => {
                const request = await openRequest();
                expect(request.speaker.value, "a world character should not be picked automatically").to.equal("");
                request.speaker.value = actor.id;

                await request.submit("ok");

                expect(messages).to.have.length(1);
                const message = foundryApi.messages.get(messages[0]);
                expect(message.speaker.actor).to.equal(actor.id);
                expect(message.speaker.alias).to.equal(actor.name);
                expect(message.whisper).to.be.empty;
                expect(message.content).to.equal("@SkillCheck[Athletik gegen 21]");
            })
        );

        it(
            "preselects the controlled token and preserves its speaker",
            withUnlinkedToken(async (token) => {
                await foundryApi.scenes.get(token.parent.id)!.view();
                token.object.control();

                const request = await openRequest();
                expect(request.speaker.value).to.equal(token.actor.id);
                await request.submit("ok");

                expect(messages).to.have.length(1);
                const message = foundryApi.messages.get(messages[0]);
                expect(message.speaker.token).to.equal(token.id);
                expect(message.speaker.scene).to.equal(token.parent.id);
            })
        );
    });
}
