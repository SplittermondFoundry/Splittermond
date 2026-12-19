import { expect } from "chai";
import sinon from "sinon";
import { afterEach, beforeEach, describe, it } from "mocha";
import { JSDOM } from "jsdom";
import { foundryApi } from "module/api/foundryApi";
import { splittermond } from "module/config";
import { formatWorldTime, timeFieldContexts, timeStepContext } from "module/worldTime/presentation";
import { worldTimeSettings } from "module/worldTime/settings";
import { createHtml } from "__tests__/handlebarHarness";
import de from "../../../../../public/lang/de.json";
import en from "../../../../../public/lang/en.json";

describe("World time translations", () => {
    function expectTranslations(german: Record<string, string>, english: Record<string, string>) {
        expect(english).to.have.all.keys(german);
        for (const [key, text] of Object.entries(german)) {
            expect(english[key].trim(), key).not.to.be.empty;
            expect(english[key].match(/\{\w+\}/g) ?? [], key).to.have.members(text.match(/\{\w+\}/g) ?? []);
        }
    }

    it("provides the same labels, messages and placeholders in English and German", () => {
        expectTranslations(de.splittermond.worldTime, en.splittermond.worldTime);
    });

    it("includes the name and hint of each world time setting in English", () => {
        for (const { key } of worldTimeSettings) {
            expectTranslations(de.splittermond.settings[key], en.splittermond.settings[key]);
        }
    });
});

describe("World time presentation", () => {
    beforeEach(() => {
        sinon.stub(foundryApi, "localize").callsFake((key) => {
            const name = key.replace("splittermond.worldTime.", "") as keyof typeof de.splittermond.worldTime;
            return de.splittermond.worldTime[name];
        });
        sinon.stub(foundryApi, "format").callsFake((key, args = {}) => {
            const name = key.replace("splittermond.worldTime.", "") as keyof typeof de.splittermond.worldTime;
            return Object.entries(args).reduce(
                (text, [key, value]) => text.replace(`{${key}}`, value),
                de.splittermond.worldTime[name]
            );
        });
    });
    afterEach(() => sinon.restore());

    it("omits year zero and includes completed years", () => {
        expect(formatWorldTime(2 * 86400 + 3 * 3600 + 15 * 60)).to.equal("Tag 2, 03:15 Uhr");
        expect(formatWorldTime(369 * 86400 + 14 * 3600 + 50 * 60)).to.equal("Jahr 1, Tag 4, 14:50 Uhr");
    });

    it("reports the seconds field's maximum and step in both time warnings", () => {
        const seconds = timeFieldContexts(0).find((field) => field.name === "second")!;
        for (const [locale, translations] of Object.entries({ de, en })) {
            const warning = translations.splittermond.worldTime.invalidTime;
            expect(warning).to.include(seconds.max.toLocaleString(locale));
            expect(warning).to.include(seconds.step.toLocaleString(locale));
        }
    });

    it("offers the configured menu steps in both directions and keeps the four quick steps in order", () => {
        const context = {
            isGM: true,
            hidden: false,
            label: "Tag 0, 00:00 Uhr",
            steps: splittermond.time.quickTimeSteps.map(timeStepContext),
        };
        const hud = new JSDOM(createHtml("templates/apps/world-time-hud.hbs", context)).window.document;
        const menu = new JSDOM(
            createHtml("templates/apps/world-time-menu.hbs", {
                steps: splittermond.time.timeSteps.map(timeStepContext),
            })
        ).window.document;

        expect(
            Array.from(hud.querySelectorAll<HTMLElement>('[data-action="advance"]'), (button) =>
                Number(button.dataset.seconds)
            )
        ).to.deep.equal([60, 300, 1800, 21600]);
        expect(
            Array.from(hud.querySelectorAll<HTMLElement>('[data-action="advance"]'), (button) => button.textContent)
        ).to.deep.equal(["+1 min", "+5 min", "+30 min", "+6 h"]);
        const menuSteps = Array.from(menu.querySelectorAll<HTMLElement>('[data-action="adjustTime"]'), (button) =>
            Number(button.dataset.seconds)
        );
        expect(menuSteps).to.deep.equal(
            [60, 300, 900, 1800, 3600, 10800, 21600, 28800, 43200, 86400, 259200, 604800, 2592000].flatMap(
                (seconds) => [-seconds, seconds]
            )
        );
        expect(menu.querySelector<HTMLDetailsElement>(".world-time-extra-steps")!.open).to.equal(false);
    });

    it("renders labelled date fields with whole-unit and half-second controls", () => {
        const fields = timeFieldContexts(369 * 86400 + 14 * 3600 + 50 * 60 + 0.5);
        const document = new JSDOM(createHtml("templates/apps/world-time-menu.hbs", { fields })).window.document;
        const inputs = Array.from(document.querySelectorAll<HTMLInputElement>(".world-time-fields input"));

        expect(inputs.map((input) => input.name)).to.deep.equal(["year", "day", "hour", "minute", "second"]);
        expect(inputs.map((input) => input.valueAsNumber)).to.deep.equal([1, 4, 14, 50, 0.5]);
        expect(inputs.map((input) => Number(input.dataset.seconds))).to.deep.equal([31536000, 86400, 3600, 60, 0.5]);
        expect(inputs.map((input) => Number(input.step))).to.deep.equal([1, 1, 1, 1, 0.5]);
        for (const input of inputs) {
            const label = document.querySelector(`label[for="${input.id}"]`)!.textContent;
            expect(label).not.to.equal("");
            const buttons = Array.from(input.parentElement!.querySelectorAll<HTMLButtonElement>("button"));
            expect(buttons.map((button) => Number(button.dataset.seconds))).to.deep.equal([
                Number(input.dataset.seconds),
                -Number(input.dataset.seconds),
            ]);
            expect(buttons.map((button) => button.getAttribute("aria-label"))).to.deep.equal([
                `${label} erhöhen`,
                `${label} verringern`,
            ]);
        }
    });

    it("leaves only the GM menu button when hidden", () => {
        const html = createHtml("templates/apps/world-time-hud.hbs", { isGM: true, hidden: true });
        const document = new JSDOM(html).window.document;

        expect(document.querySelectorAll("button").length).to.equal(1);
        expect(document.querySelector('[data-action="menu"]')).not.to.equal(null);
        expect(document.querySelector(".world-time-label")).to.equal(null);
    });

    it("offers players no time controls", () => {
        const html = createHtml("templates/apps/world-time-hud.hbs", { isGM: false, label: "Tag 0, 00:00 Uhr" });
        const document = new JSDOM(html).window.document;

        expect(document.querySelectorAll("button").length).to.equal(0);
        expect(document.querySelector(".world-time-label")?.textContent).to.equal("Tag 0, 00:00 Uhr");
    });
});
