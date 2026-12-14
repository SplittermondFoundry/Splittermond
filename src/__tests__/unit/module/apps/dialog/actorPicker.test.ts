import { expect } from "chai";
import { JSDOM } from "jsdom";
import { createHtml } from "__tests__/handlebarHarness";
import { activateActorPicker } from "module/apps/dialog/actorPicker";
import type { CheckDialogTemplateContext } from "module/apps/dialog/check-dialog";

describe("Skill check actor picker", () => {
    function openPicker() {
        const actors = [
            { key: "first", label: "Wache 1", actorName: "Aelfas" },
            { key: "second", label: "Wache 2", actorName: "Cederion" },
            { key: "third", label: "Bote [Nord]" },
        ];
        const html = createHtml("templates/apps/dialog/check-dialog.hbs", {
            baseId: "check",
            skill: { label: "Athletik" },
            modifier: 0,
            difficulty: 21,
            rollModes: {},
            emphasis: [],
            skillTooltip: "",
            actors,
            selectedActor: actors[1],
        } satisfies CheckDialogTemplateContext);
        const { window } = new JSDOM(html);
        window.HTMLElement.prototype.scrollIntoView = () => {};
        const picker = window.document.querySelector<HTMLElement>(".actor-picker")!;
        const input = picker.querySelector("input")!;
        const trigger = picker.querySelector("button")!;
        const choices: string[] = [];
        activateActorPicker(picker, async (key) => {
            choices.push(key);
        });
        trigger.click();
        return {
            trigger,
            choices,
            search(value: string) {
                input.value = value;
                input.dispatchEvent(new window.Event("input", { bubbles: true }));
            },
            key(key: string) {
                return input.dispatchEvent(
                    new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
                );
            },
            get visible() {
                return Array.from(
                    picker.querySelectorAll<HTMLElement>('[role="option"]:not([hidden])'),
                    (option) => option.dataset.key
                );
            },
        };
    }

    it("filters by token and character name, treating search characters literally", () => {
        const picker = openPicker();

        picker.search("wAcHe");
        expect(picker.visible).to.deep.equal(["first", "second"]);
        picker.search(" ELfa ");
        expect(picker.visible).to.deep.equal(["first"]);
        picker.search("[");
        expect(picker.visible).to.deep.equal(["third"]);
    });

    it("navigates only matching actors and consumes Enter before form submission", () => {
        const picker = openPicker();
        picker.search("Wache");

        picker.key("ArrowUp");
        const propagate = picker.key("Enter");

        expect(propagate).to.be.false;
        expect(picker.choices).to.deep.equal(["second"]);
    });

    it("keeps the previous selection on no match or Escape and resets search on reopening", () => {
        const picker = openPicker();

        picker.search("missing");
        picker.key("Enter");
        expect(picker.visible).to.be.empty;
        picker.key("Escape");

        expect(picker.trigger.getAttribute("aria-expanded")).to.equal("false");
        expect(picker.choices).to.be.empty;
        picker.trigger.click();
        expect(picker.visible).to.have.length(3);
        picker.key("Enter");
        expect(picker.choices).to.deep.equal(["second"]);
    });
});
