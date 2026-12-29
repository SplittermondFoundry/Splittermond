import { FoundryDialog } from "module/api/Application";
import sinon, { type SinonStub } from "sinon";
import { foundryApi } from "module/api/foundryApi";
import { expect } from "chai";
import { askUserForTickAddition } from "module/combat/TickAdditionDialog";
import { JSDOM } from "jsdom";
import { splittermond } from "module/config";

describe("TickAdditonDialog", () => {
    const sandbox = sinon.createSandbox();
    let promptMock: SinonStub<Parameters<typeof FoundryDialog.prompt>, ReturnType<typeof FoundryDialog.prompt>>;
    beforeEach(() => {
        promptMock = sandbox.stub<Parameters<typeof FoundryDialog.prompt>, ReturnType<typeof FoundryDialog.prompt>>();
        sandbox.define(FoundryDialog, "prompt", promptMock);
        sandbox.stub(foundryApi, "localize").callsFake((key: string) => key);
    });
    afterEach(() => {
        sandbox.restore();
    });

    it("should return 0 when dialog is cancelled", async () => {
        promptMock.rejects();
        expect(await askUserForTickAddition(30, "")).to.equal(0);
    });

    [
        [121, 1.008],
        [324, 2.7],
        [1440, 12],
    ].forEach(([ticks, minutes]) => {
        it(`should convert ticks into minutes for ${ticks} ticks`, async () => {
            promptMock.resolves(minutes);
            const result = await askUserForTickAddition(ticks, "");
            expect(promptMock.calledOnce).to.be.true;
            const doc = new JSDOM(promptMock.lastCall.firstArg.content).window.document;
            expect(doc.querySelector("label")?.textContent).to.equal("min");
            expect((doc.querySelector("input") as HTMLInputElement).valueAsNumber).to.equal(minutes);
            expect(result).to.equal(ticks);
        });
    });
    it("should convert ticks into hours for large tick values", async () => {
        sandbox
            .stub(splittermond, "time")
            .value({ timeUnits: ["T", "min", "h"], relativeDurations: { T: 1, min: 12, h: 720 } });
        promptMock.rejects(725);

        await askUserForTickAddition(725, "");

        const dom = new JSDOM(promptMock.lastCall.firstArg.content);
        expect(dom.window.document.querySelector("label")?.textContent).to.contain("h");
    });

    it("should convert ticks into days for very large tick values", async () => {
        sandbox
            .stub(splittermond, "time")
            .value({ timeUnits: ["T", "min", "d"], relativeDurations: { T: 1, min: 12, d: 17280 } });
        promptMock.resolves(1); // Simulate user entering 1 day

        await askUserForTickAddition(2 * 17280, ""); // 17280 ticks = 1 day

        const dom = new JSDOM(promptMock.lastCall.firstArg.content);
        expect(dom.window.document.querySelector("label")?.textContent).to.contain("d");
    });

    [1, 2, 3, 15, 63, 119, 120, 240, 480, 1440].forEach((ticks) => {
        it(`should display integer interval of ${ticks} without decimals`, async () => {
            promptMock.resolves(ticks);

            await askUserForTickAddition(ticks, "");

            expect(promptMock.calledOnce).to.be.true;
            const doc = new JSDOM(promptMock.lastCall.firstArg.content).window.document;
            expect((doc.querySelector("input") as HTMLInputElement).value).to.match(/^\d+$/);
        });
    });

    [0, 3].forEach((suggestion) => {
        it(`should accept zero without a warning or error when the suggestion is ${suggestion} ticks`, async () => {
            const warn = sandbox.stub(foundryApi, "warnUser");
            const report = sandbox.stub(foundryApi, "reportError");
            promptMock.resolves(0);

            const ticks = await askUserForTickAddition(suggestion, "");

            expect(ticks).to.equal(0);
            sinon.assert.notCalled(warn);
            sinon.assert.notCalled(report);
        });
    });

    [3, 25].forEach((suggestion) => {
        it(`should warn and discard a negative entry instead of adding ${suggestion} suggested ticks`, async () => {
            const warn = sandbox.stub(foundryApi, "warnUser");
            promptMock.resolves(-4);

            const ticks = await askUserForTickAddition(suggestion, "");

            sinon.assert.calledOnceWithExactly(warn, "splittermond.applications.addTickDialogue.noNegativeNumbers");
            expect(ticks).to.equal(0);
        });
    });

    it("should return correct ticks when user enters a value", async () => {
        promptMock.resolves(5);
        expect(await askUserForTickAddition(300, "Enter value")).to.equal(600);
    });

    ["not-a-number", NaN, Infinity, -Infinity, Number.MAX_VALUE].forEach((value) => {
        it(`should report invalid input and return zero for ${value} minutes`, async () => {
            const report = sandbox.stub(foundryApi, "reportError");
            promptMock.resolves(value);

            const ticks = await askUserForTickAddition(300, "");

            sinon.assert.calledOnceWithExactly(report, "splittermond.applications.addTickDialogue.invalidNumber");
            expect(ticks).to.equal(0);
        });
    });

    it("should render input and label inside a div", async () => {
        promptMock.resolves(5);
        await askUserForTickAddition(60, "Structure test");
        const dom = new JSDOM(promptMock.lastCall.firstArg.content);
        const div = dom.window.document.querySelector("div");
        expect(div?.querySelector("input")).to.not.be.null;
        expect(div?.querySelector("label")).to.not.be.null;
    });

    it("should handle extremely large tick values", async () => {
        promptMock.resolves(1000000);
        await askUserForTickAddition(1000000, "Large value test");
        const dom = new JSDOM(promptMock.lastCall.firstArg.content);
        expect(dom.window.document.querySelector("label")?.textContent).to.not.be.empty;
    });
});
