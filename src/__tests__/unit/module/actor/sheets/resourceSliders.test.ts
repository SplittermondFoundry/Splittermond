import "../../../foundryMocks";
import { expect } from "chai";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, it } from "mocha";
import sinon from "sinon";
import { createHtml } from "__tests__/handlebarHarness";
import SplittermondActor from "module/actor/actor";
import { activateResourceSliders } from "module/actor/sheets/resourceSliders";
import { FoundryDialog } from "module/api/Application";
import { foundryApi } from "module/api/foundryApi";

describe("Actor sheet resource sliders", () => {
    const sandbox = sinon.createSandbox();
    const template = "templates/sheets/actor/parts/focus-health.hbs";
    let prompt: sinon.SinonStub<Parameters<typeof FoundryDialog.prompt>, ReturnType<typeof FoundryDialog.prompt>>;
    const health = {
        max: 35,
        total: { value: 6, percentage: (100 * 6) / 35 },
        available: { value: 4, percentage: (100 * 4) / 35 },
        consumed: { value: 29 },
        exhausted: { value: 2 },
    };
    const focus = {
        max: 20,
        available: { value: 13, percentage: 65 },
        consumed: { value: 2 },
        exhausted: { value: 3 },
        bonusPool: { remaining: 0 },
    };

    beforeEach(() => {
        prompt = sandbox.stub<Parameters<typeof FoundryDialog.prompt>, ReturnType<typeof FoundryDialog.prompt>>();
        sandbox.define(FoundryDialog, "prompt", prompt);
        sandbox.stub(foundryApi, "localize").callsFake((key) => key);
        sandbox
            .stub(foundryApi, "format")
            .callsFake((key, values) =>
                key === "splittermond.resourceSlider.change" ? `${values.before} → ${values.after}` : key
            );
    });
    afterEach(() => sandbox.restore());

    function render(track = focus, capacity = 20, channeled = 2) {
        const system = { health, focus: track };
        const actor = sandbox.createStubInstance(SplittermondActor);
        const update = sandbox.stub();
        Object.assign(actor, { system, update });
        const { window } = new JSDOM(createHtml(template, { editable: true, system }));
        const root = window.document.body;
        activateResourceSliders(root, actor, { capacity, channeled });
        const lp = root.querySelector<HTMLInputElement>(".bar-health input")!;
        const fp = root.querySelector<HTMLInputElement>(".bar-focus input")!;
        return { window, root, lp, fp, actor, update };
    }

    it("keeps the displayed values but omits both sliders on read-only sheets", () => {
        const { document } = new JSDOM(createHtml(template, { editable: false, system: { health, focus } })).window;
        expect(document.querySelector(".bar-health .value")?.textContent?.trim()).to.equal("6");
        expect(document.querySelector(".bar-focus .value")?.textContent?.trim()).to.equal("13");
        expect(document.querySelector(".resource-slider")).to.be.null;
    });

    it("restores normal damage up to full health without changing stun damage", async () => {
        const { lp, update, actor } = render();
        lp.value = "40";
        await lp.onchange!(new Event("change"));
        expect(update.firstCall.args).to.deep.equal([{ "system.health.consumed.value": 0 }]);
        expect(actor.applyCost.called).to.be.false;
    });

    it("restores the original fill and badge when a drag is cancelled", () => {
        const { window, lp, root, actor, update } = render();
        const fill = root.querySelector<HTMLElement>(".bar-health .available")!;
        const initial = fill.style.width;
        lp.value = "0";
        lp.dispatchEvent(new window.Event("input"));
        expect(fill.style.width).to.equal("0%");
        lp.dispatchEvent(new window.Event("pointercancel"));
        expect(fill.style.width).to.equal(initial);
        expect(root.querySelector(".bar-health .value")?.textContent).to.equal("6");
        expect(update.called || actor.applyCost.called).to.be.false;
    });

    it("restricts refunds to the existing split and excludes channeled focus", async () => {
        const { fp, update } = render();
        expect(fp.max).to.equal("18");
        prompt.resolves(1);
        fp.value = "17";
        await fp.onchange!(new Event("change"));
        const dialog = new JSDOM(prompt.firstCall.firstArg.content).window.document;
        const input = dialog.querySelector<HTMLInputElement>("input[name=consumed]")!;
        expect(input.type).to.equal("number");
        expect(input.value).to.equal("1");
        expect([input.min, input.max]).to.deep.equal(["1", "2"]);
        expect(update.firstCall.args).to.deep.equal([
            {
                "system.focus.consumed.value": 1,
                "system.focus.exhausted.value": 0,
            },
        ]);
    });

    it("keeps labels and the exhausted amount linked to their own focus dialog", async () => {
        prompt.resolves(null);
        for (const { fp } of [render(), render()]) {
            fp.value = "9";
            await fp.onchange!(new Event("change"));
        }

        const dialogs = prompt.getCalls().map(({ firstArg }) => `<dialog>${firstArg.content}</dialog>`);
        expect(dialogs).to.have.lengthOf(2);
        const { document } = new JSDOM(dialogs.join("")).window;
        for (const dialog of document.querySelectorAll("dialog")) {
            const [consumed, exhausted] = dialog.querySelectorAll("label");
            const input = dialog.querySelector("input")!;
            const output = dialog.querySelector("output")!;
            expect(consumed.control, "local consumed input").to.equal(input);
            expect(exhausted.control, "local exhausted output").to.equal(output);
            expect(output.htmlFor.value).to.equal(input.id);
        }
    });

    for (const invalid of [-1, 1.5, 5]) {
        it(`rejects an invalid consumed share of ${invalid} when spending four focus`, async () => {
            const { fp, actor, update } = render();
            prompt.resolves(invalid);
            fp.value = "9";
            await fp.onchange!(new Event("change"));
            expect(fp.value).to.equal("13");
            expect(actor.applyCost.called || update.called).to.be.false;
        });
    }

    it("restores the preview without booking a cost when the allocation dialog closes", async () => {
        const { window, fp, actor, root, update } = render();
        prompt.resolves(null);
        fp.value = "8";
        fp.dispatchEvent(new window.Event("input"));
        await fp.onchange!(new Event("change"));
        expect(fp.value).to.equal("13");
        expect(root.querySelector(".bar-focus .value")?.textContent).to.equal("13");
        expect(update.called || actor.applyCost.called).to.be.false;
    });

    it("shows when spending a bonus also leaves an existing channel uncovered", async () => {
        const { fp, actor } = render({
            ...focus,
            available: { value: 15, percentage: 75 },
            bonusPool: { remaining: 3 },
        });
        prompt.resolves(1);
        fp.value = "11";
        await fp.onchange!(new Event("change"));
        expect(prompt.firstCall.firstArg.content).to.contain("15 → 9");
        const [type, cost] = actor.applyCost.firstCall.args;
        expect(type).to.equal("focus");
        expect(cost.consumed).to.equal(1);
        expect(cost.exhausted).to.equal(3);
    });

    it("caps the channel at the reduced capacity when previewing a focus bonus payment", async () => {
        const { fp } = render(
            {
                max: 10,
                available: { value: 3, percentage: 30 },
                consumed: { value: 0 },
                exhausted: { value: 0 },
                bonusPool: { remaining: 3 },
            },
            10,
            10
        );
        prompt.resolves(0);

        fp.value = "1";
        await fp.onchange!(new Event("change"));

        expect(prompt.firstCall.firstArg.content).to.contain("3 → 1");
    });

    it("ignores a confirmation after the sheet has replaced the slider", async () => {
        const { fp, actor, update } = render();
        prompt.resolves(1);
        fp.value = "9";
        const confirmation = fp.onchange!(new Event("change"));
        fp.remove();
        await confirmation;
        expect(update.called || actor.applyCost.called).to.be.false;
    });

    it("disables a zero-stat focus track even when a bonus is active", () => {
        const { fp } = render(
            { ...focus, max: 0, available: { value: 0, percentage: 0 }, bonusPool: { remaining: 5 } },
            5
        );
        expect(fp.disabled).to.be.true;
    });
});
