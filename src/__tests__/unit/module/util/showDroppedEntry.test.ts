import { expect } from "chai";
import sinon from "sinon";
import { JSDOM } from "jsdom";
import { FoundryApplication } from "module/api/Application";
import { showDroppedEntry } from "module/util/showDroppedEntry";

describe("showDroppedEntry", () => {
    const sandbox = sinon.createSandbox();
    let sheet: InstanceType<typeof FoundryApplication>;
    let events: EventTarget;
    let rendered: boolean;
    let addEventListener: sinon.SinonStub;
    let removeEventListener: sinon.SinonStub;
    let changeTab: sinon.SinonStub<Parameters<typeof sheet.changeTab>, ReturnType<typeof sheet.changeTab>>;

    beforeEach(() => {
        rendered = true;
        sheet = new FoundryApplication({});
        Object.defineProperty(sheet, "element", { value: new JSDOM().window.document.body });
        Object.defineProperty(sheet, "rendered", { get: () => rendered });
        events = new EventTarget();
        addEventListener = sandbox.stub(sheet, "addEventListener").callsFake(events.addEventListener.bind(events));
        removeEventListener = sandbox
            .stub<Parameters<typeof sheet.removeEventListener>, ReturnType<typeof sheet.removeEventListener>>()
            .callsFake(events.removeEventListener.bind(events));
        sandbox.define(sheet, "removeEventListener", removeEventListener);
        changeTab = sandbox.stub<Parameters<typeof sheet.changeTab>, ReturnType<typeof sheet.changeTab>>();
        sandbox.define(sheet, "changeTab", changeTab);
    });
    afterEach(() => sandbox.restore());

    function addRow() {
        sheet.element.innerHTML =
            '<section data-tab="effects"><ol class="effects-list"><li class="effect-card" data-effect-id="new"></li></ol></section>';
        const row = sheet.element.querySelector("li")!;
        const scroll = sandbox.stub();
        const animate = sandbox.stub();
        sandbox.define(row, "scrollIntoView", scroll);
        sandbox.define(row, "animate", animate);
        return { scroll, animate };
    }

    it("reveals an existing row and forces the tab DOM to match the selected tab without rendering", () => {
        const { scroll, animate } = addRow();
        const render = sandbox.spy(sheet, "render");
        showDroppedEntry(sheet, "effects", '[data-effect-id="new"]');
        expect(changeTab.firstCall.args).to.deep.equal(["effects", "primary", { force: true }]);
        sinon.assert.callOrder(changeTab, scroll, animate);
        expect(render.called, "Revealing an existing row must not request another render").to.be.false;
        expect(addEventListener.called, "An existing row needs no pending render listener").to.be.false;
    });

    for (const alreadyRendered of [true, false]) {
        it(`waits for the row when rendered is ${alreadyRendered} and removes its listeners after highlighting`, () => {
            rendered = alreadyRendered;
            const render = sandbox.spy(sheet, "render");
            showDroppedEntry(sheet, "effects", '[data-effect-id="new"]');
            if (!alreadyRendered) {
                expect(changeTab.called, "Tab activation must wait until the pending render finishes").to.be.false;
            }

            // A queued render can still precede the document update that adds the row.
            events.dispatchEvent(new Event("render"));
            const { animate } = addRow();
            rendered = true;
            events.dispatchEvent(new Event("render"));
            const changes = changeTab.callCount;
            events.dispatchEvent(new Event("render"));
            expect(changeTab.callCount).to.equal(changes);
            expect(animate.calledOnce, "The new row is highlighted once, even after subsequent renders").to.be.true;
            expect(render.called, "Waiting for a document update must not request another render").to.be.false;
            expect(removeEventListener.args.map(([type]) => type)).to.deep.equal(["render", "close"]);
        });
    }

    it("cancels a pending reveal when the sheet closes", () => {
        rendered = false;
        showDroppedEntry(sheet, "effects", '[data-effect-id="new"]');
        events.dispatchEvent(new Event("close"));
        const { animate } = addRow();
        rendered = true;
        events.dispatchEvent(new Event("render"));
        expect(changeTab.called, "Closing the sheet must cancel pending tab activation").to.be.false;
        expect(animate.called, "Closing the sheet must cancel pending highlighting").to.be.false;
    });

    it("highlights a newly rendered moonsign without changing tabs or retaining listeners", () => {
        const changeTab = sandbox.stub(sheet, "changeTab");
        showDroppedEntry(sheet, undefined, '[data-item-id="new"]');
        sheet.element.innerHTML =
            '<header><div class="moonsign"><img class="moonsign-image"><label class="moonsign-label"><a data-item-id="new">Moon sign</a></label></div></header>';
        const moonsign = sheet.element.querySelector(".moonsign")!;
        const scroll = sandbox.stub();
        const animate = sandbox.stub();
        sandbox.define(moonsign, "scrollIntoView", scroll);
        sandbox.define(moonsign, "animate", animate);

        events.dispatchEvent(new Event("render"));
        events.dispatchEvent(new Event("render"));

        expect(scroll.calledOnce).to.be.true;
        expect(animate.calledOnce).to.be.true;
        expect(changeTab.called).to.be.false;
        expect(removeEventListener.args.map(([type]) => type)).to.deep.equal(["render", "close"]);
    });
});
