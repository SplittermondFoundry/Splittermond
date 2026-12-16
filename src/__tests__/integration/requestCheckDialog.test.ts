import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";
import type SplittermondActor from "module/actor/actor";
import CheckDialog from "module/apps/dialog/check-dialog";
import RequestCheckDialog from "module/apps/dialog/RequestCheckDialog";
import { Dice } from "module/check/dice";
import { actorRetriever } from "module/data/EntityRetriever";
import { of } from "module/modifiers/expressions/scalar";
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

        function limitWorldActors(...actors: SplittermondActor[]) {
            // Only restrict enumeration. UUIDs, ownership and post-dialog lookups use real documents.
            sandbox.stub(actorRetriever, "actors").get(() => ({ contents: actors }));
        }

        function withoutScene(...actors: SplittermondActor[]) {
            limitWorldActors(...actors);
            sandbox.stub(foundryApi, "currentScene").get(() => null);
        }

        async function openRequest(skill = "athletics", difficulty = 21) {
            const render = sandbox.spy(RequestCheckDialog.prototype, "render");
            const createMessage = foundryApi.createChatMessage.bind(foundryApi);
            sandbox.stub(foundryApi, "createChatMessage").callsFake(async (data) => {
                const message = await createMessage(data);
                messages.push(message.id);
                return message;
            });
            await requestSkillCheck(skill, difficulty);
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

        async function openRoll(
            start: () => ReturnType<typeof skillCheck> | void = () => skillCheck("athletics", { difficulty: 21 })
        ) {
            const render = sandbox.spy(CheckDialog.prototype, "render");
            const roll = start();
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
                submit(action = "standard") {
                    form.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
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

        it("keeps a request at zero when stepping below it with buttons or the mouse wheel", async () => {
            const { form } = await openRequest("athletics", 2);
            const input = form.querySelector<HTMLInputElement>('[name="difficulty"]')!;

            for (const action of ["dec-value-5", "dec-value-3", "dec-value"]) {
                form.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
                expect(input.value).to.equal("0");
            }
            input.dispatchEvent(new WheelEvent("wheel", { deltaY: 1 }));
            expect(input.value).to.equal("0");
            input.dispatchEvent(new WheelEvent("wheel", { deltaY: -1 }));
            expect(input.value).to.equal("1");
        });

        it("opens a negative macro preset at zero and posts a usable link without a target", async () => {
            const request = await openRequest("athletics", -5);
            expect(request.form.querySelector<HTMLInputElement>('[name="difficulty"]')!.value).to.equal("0");

            await request.submit("ok");

            expect(messages).to.have.length(1);
            expect(foundryApi.messages.get(messages[0]).content).to.contain("@SkillCheck[Athletik]");
            const selector = `[data-message-id="${messages[0]}"] .skill-check-request a.rollable`;
            await passesEventually(() =>
                expect(document.querySelector<HTMLElement>(selector)?.dataset.difficulty).to.equal("0")
            );
        });

        it("keeps a negative entry open for correction without posting a request", async () => {
            const warn = sandbox.stub(foundryApi, "warnUser");
            const request = await openRequest();
            const input = request.form.querySelector<HTMLInputElement>('[name="difficulty"]')!;
            input.value = "-5";

            request.form.querySelector<HTMLButtonElement>('[data-action="ok"]')!.click();

            await passesEventually(
                () => expect(warn.calledOnceWith("splittermond.negativeRequestDifficulty")).to.be.true
            );
            expect(request.form.isConnected).to.be.true;
            expect(messages).to.be.empty;
            input.value = "5";
            await request.submit("ok");
            expect(messages).to.have.length(1);
            expect(foundryApi.messages.get(messages[0]).content).to.contain("@SkillCheck[Athletik gegen 5]");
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

        it(
            "rolls the requested skill and difficulty from a public chat link without a token",
            withActor(
                withActor(async (actor, other) => {
                    withoutScene(actor, other);
                    const request = await openRequest();
                    expect(request.form.querySelector('[name="speaker"]')).to.be.null;

                    checkSteps(request.form, "difficulty", 21);
                    await request.submit("ok");

                    expect(messages).to.have.length(1);
                    const message = foundryApi.messages.get(messages[0]);
                    expect(message.whisper).to.be.empty;
                    expect(message.content).to.contain("@SkillCheck[Athletik gegen 21]");
                    const selector = `[data-message-id="${message.id}"] .skill-check-request a.rollable`;
                    await passesEventually(() => {
                        const link = document.querySelector<HTMLElement>(selector);
                        expect(link?.dataset.skill).to.equal("athletics");
                        expect(link?.dataset.difficulty).to.equal("21");
                    });

                    const check = await openRoll(() => document.querySelector<HTMLElement>(selector)!.click());
                    await check.choose(actor.uuid, actor.name);
                    await check.submit();

                    await passesEventually(() => expect(messages, "request and roll").to.have.length(2));
                    const result = foundryApi.messages.get(messages[1]);
                    expect(result.speaker.actor).to.equal(actor.id);
                    expect(result.getFlag("splittermond", "check")).to.include({ skill: "athletics", difficulty: 21 });
                })
            )
        );

        it(
            "rolls for the only available world character and provides matching value controls",
            withActor(async (actor) => {
                withoutScene(actor);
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
                withActor(async (actor, other) => {
                    withoutScene(actor, other);
                    sandbox.stub(foundryApi, "getSpeaker").returns({ actor: null, token: null, scene: "", alias: "" });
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
            "preselects the assigned character when no token is controlled",
            withScene(
                withActor(
                    withActor(async (assigned, other, scene) => {
                        limitWorldActors(other, assigned);
                        await scene.view();
                        sandbox.stub(foundryApi.currentUser, "character").get(() => assigned);

                        const check = await openRoll();

                        expect(check.picker?.textContent?.trim()).to.equal(assigned.name);
                        const result = await check.submit();
                        expect(result && "speaker" in result && result.speaker.actor).to.equal(assigned.id);
                    })
                )
            )
        ).timeout(10000);

        it(
            "informs the player without opening a dialog or rolling when no character is owned",
            withActor(
                withPlayer(async (player, actor) => {
                    withoutScene(actor);
                    sandbox.stub(foundryApi, "currentUser").get(() => player);
                    const inform = sandbox.stub(foundryApi, "informUser");
                    const open = sandbox.stub(CheckDialog, "create").resolves(null);
                    const roll = sandbox.spy(Dice, "check");
                    const send = sandbox.spy(foundryApi, "createChatMessage");

                    const result = await skillCheck("athletics");

                    expect(result).to.be.undefined;
                    expect(inform.calledOnceWith("splittermond.noRollActor"), "missing permission notice").to.be.true;
                    expect(open.called, "opened a dialog without an eligible actor").to.be.false;
                    expect(roll.called, "rolled without an eligible actor").to.be.false;
                    expect(send.called, "posted a message without an eligible actor").to.be.false;
                })
            )
        );

        it(
            "preselects the controlled token and switches to a world character via the keyboard without rolling",
            withUnlinkedToken(
                withActor(async (actor, token) => {
                    limitWorldActors(actor);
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
            "keeps the modifier, difficulty and message mode when switching to an unlinked token",
            withUnlinkedToken(
                withActor(async (actor, token) => {
                    limitWorldActors(actor);
                    await foundryApi.scenes.get(token.parent.id)!.view();
                    token.object.control();
                    const check = await openRoll(() => actor.rollSkill("athletics", { difficulty: 21 }));
                    expect(check.picker?.textContent?.trim()).to.equal(actor.name);
                    check.form.querySelector<HTMLInputElement>('[name="modifier"]')!.value = "3";
                    check.form.querySelector<HTMLInputElement>('[name="difficulty"]')!.value = "24";
                    check.form.querySelector<HTMLSelectElement>('[name="messageMode"]')!.value = "gm";

                    await check.choose(token.uuid, token.name);

                    expect(check.form.querySelector<HTMLInputElement>('[name="modifier"]')?.value).to.equal("3");
                    expect(check.form.querySelector<HTMLInputElement>('[name="difficulty"]')?.value).to.equal("24");
                    expect(check.form.querySelector<HTMLSelectElement>('[name="messageMode"]')?.value).to.equal("gm");
                    const result = await check.submit();
                    expect(result && "speaker" in result && result.speaker.token).to.equal(token.id);
                    expect(result && "speaker" in result && result.getFlag("splittermond", "check")).to.deep.include({
                        difficulty: 24,
                        modifierElements: [
                            { description: foundryApi.localize("splittermond.modifier"), value: "3", isMalus: false },
                        ],
                    });
                })
            )
        ).timeout(10000);

        it(
            "replaces the skill value, emphases and roll preset when changing characters",
            withActor(
                withActor(async (source, target) => {
                    withoutScene(source, target);
                    await target.update({ system: { skills: { athletics: { points: 6 } } } });
                    source.modifier.add("athletics", { name: "Climbing", type: "innate" }, of(1), true);
                    target.modifier.add("athletics", { name: "Jumping", type: "innate" }, of(2), true);
                    target.modifier.add(
                        "check.require",
                        { name: "Condition", type: "innate", rollType: "safety" },
                        of(0)
                    );
                    const check = await openRoll(() =>
                        source.rollSkill("athletics", { preSelectedModifier: ["Climbing"] })
                    );
                    const value = () => check.form.querySelector(".skill .formula-part:last-child .value")?.textContent;
                    expect(value()).to.equal(source.skills.athletics.value.display);
                    expect(
                        check.form.querySelector<HTMLInputElement>('[data-name="Climbing"]')?.checked,
                        "initial emphasis"
                    ).to.be.true;
                    expect(check.form.querySelector('button[type="submit"]')?.getAttribute("data-action")).to.equal(
                        "standard"
                    );

                    await check.choose(target.uuid, target.name);

                    expect(value()).to.equal(target.skills.athletics.value.display);
                    expect(check.form.querySelector('[data-name="Climbing"]')).to.be.null;
                    const emphasis = check.form.querySelector<HTMLInputElement>('[data-name="Jumping"]')!;
                    expect(emphasis.checked, "new emphasis should start unchecked").to.be.false;
                    expect(check.form.querySelector('button[type="submit"]')?.getAttribute("data-action")).to.equal(
                        "safety"
                    );
                    emphasis.click();
                    const result = await check.submit("safety");
                    expect(result && "speaker" in result && result.getFlag("splittermond", "check")).to.deep.include({
                        skillValue: target.skills.athletics.baseValue,
                        rollType: "safety",
                        modifierElements: [{ description: "Jumping", value: "2", isMalus: false }],
                    });
                })
            )
        );

        it(
            "does not fall back to the world actor if the selected token is deleted before rolling",
            withScene(
                withActor(async (actor, scene) => {
                    limitWorldActors(actor);
                    const [token] = await scene.createEmbeddedDocuments("Token", [
                        { type: "base", actorId: actor.id, actorLink: true, name: "Scout" },
                    ]);
                    await scene.view();
                    token.object.control();
                    const inform = sandbox.stub(foundryApi, "informUser");
                    const roll = sandbox.spy(Dice, "check");
                    const send = sandbox.spy(foundryApi, "createChatMessage");
                    const check = await openRoll();

                    await scene.deleteEmbeddedDocuments("Token", [token.id]);
                    const result = await check.submit();

                    expect(result).to.be.undefined;
                    expect(inform.calledWith("splittermond.noRollActor")).to.be.true;
                    expect(roll.called, "rolled for a deleted token").to.be.false;
                    expect(send.called, "posted a message for a deleted token").to.be.false;
                })
            )
        ).timeout(10000);

        it(
            "uses the chosen token as the roll speaker when two linked tokens share a character",
            withScene(
                withActor(async (actor, scene) => {
                    limitWorldActors(actor);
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
                        const owner = actorRetriever.get(token.actor.id)!;
                        limitWorldActors(owner, other);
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
